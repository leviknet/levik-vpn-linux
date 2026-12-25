import { ltePersonalRoute } from "../../desktop-core/main/vpn/ltePersonal";
import { applyRemoteTlsFragment } from "../../desktop-core/main/vpn/transportPolicy";
import { withXhttpMux } from "../../desktop-core/main/vpn/xhttpMux";
import { EXTERNAL_AUTO_ID } from "../../shared/externalPool";
import { compiledServiceRoutes, withServiceRoutes } from "./serviceRoutes";
import { isIP } from "node:net";
import type { AppSettings, TunnelServer } from "../../shared/contracts";
import type { PreparedTunnelProfile } from "./tunnelProfile";
import { XRAY_STATS_ENDPOINT } from "./xrayStats";
import { TUNNEL_HEALTH_PORT, TUNNEL_HEALTH_TAG } from "./tunnelHealth";
import { resolveProcessCompanions } from "../../shared/processes";

const LOCAL_CIDRS = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.168.0.0/16", "224.0.0.0/4", "255.255.255.255/32",
  "::1/128", "fc00::/7", "fe80::/10", "ff00::/8",
];

// More-specific half-default routes always win over a physical adapter's
// existing default route on Linux, independently of its interface metric.
const FULL_TUN_ROUTES = ["0.0.0.0/1", "128.0.0.0/1", "::/1", "8000::/1"];

const RUSSIAN_GEOSITES = ["geosite:category-ru"];
const RUSSIAN_IPS = ["geoip:ru"];
const BLOCKED_DOMAINS = [
  "domain:instagram.com", "domain:cdninstagram.com", "domain:facebook.com", "domain:fbcdn.net",
  "domain:x.com", "domain:twitter.com", "domain:twimg.com", "domain:openai.com", "domain:chatgpt.com",
  "domain:oaistatic.com", "domain:oaiusercontent.com", "domain:claude.ai", "domain:anthropic.com",
  "domain:notion.so", "domain:notion.site", "domain:discord.com", "domain:discordapp.com",
  "domain:discord.gg", "domain:discord.media", "domain:discordapp.net", "domain:discordcdn.com",
  "geosite:discord", "domain:canva.com", "domain:linkedin.com", "domain:licdn.com",
  "domain:spotify.com", "domain:rutracker.org", "domain:flibusta.is", "domain:meduza.io",
  "domain:bbc.com", "domain:dw.com", "domain:svoboda.org", "domain:rferl.org",
  "domain:zona.media", "domain:theins.ru", "domain:novayagazeta.eu", "domain:holod.media",
  "domain:vpngenerator.org", "domain:ntc.party",
];
// Public resolvers that authenticate their DoH service by hostname.
const DOH_HOSTS: Readonly<Record<string, string>> = {
  "8.8.8.8": "dns.google", "8.8.4.4": "dns.google",
  "9.9.9.9": "dns.quad9.net", "149.112.112.112": "dns.quad9.net",
  "94.140.14.14": "dns.adguard-dns.com", "94.140.15.15": "dns.adguard-dns.com",
  "94.140.14.140": "unfiltered.adguard-dns.com", "94.140.14.141": "unfiltered.adguard-dns.com",
  "94.140.14.15": "family.adguard-dns.com", "94.140.15.16": "family.adguard-dns.com",
};

export function buildXrayConfig(
  profile: PreparedTunnelProfile,
  server: TunnelServer,
  settings: AppSettings,
  russianCidrs: readonly string[] = RUSSIAN_IPS,
  xhttpMuxHosts: readonly string[] = [],
  fragmentSniHosts: readonly string[] = [],
): Record<string, unknown> {
  const muxHosts = new Set(xhttpMuxHosts);
  if (server.id === EXTERNAL_AUTO_ID) throw new Error("Сначала проверьте безлимитные серверы");
  profile = { ...profile, servers: profile.servers.filter((item) => item.id !== EXTERNAL_AUTO_ID) };
  const selectedOutbound = server.trustTunnel || server.tuic ? {
    tag: server.tag, protocol: "vless",
    settings: { vnext: [{ address: "127.0.0.1", port: 1, users: [{ id: "00000000-0000-4000-8000-000000000000", encryption: "none" }] }] },
  } : withEndpointResolution(withXhttpMux(withAntiDpi(server, settings), muxHosts));
  const bootstrapDomains = endpointDomains(server.outbound);
  const directDomains = [...profile.directDomains];
  const proxyDomains = [...profile.proxyDomains];
  if (settings.routingMode === "blockedOnly") proxyDomains.push(...BLOCKED_DOMAINS);
  const processes = resolveProcessCompanions(settings.splitTunnelProcesses);
  const processBypass = settings.splitTunnelMode === "bypass" && processes.length > 0;

  const lte = ltePersonalRoute(profile.ltePersonal, server, profile.servers,
    settings.splitTunnelMode === "only" ? processes : undefined);
  const includedAppRule: Record<string, unknown> | undefined = settings.splitTunnelMode === "only" && processes.length
    ? { type: "field", process: processes, network: "tcp,udp", outboundTag: server.tag } : undefined;

  const rules: Record<string, unknown>[] = [
    { type: "field", inboundTag: ["levik-dns"], outboundTag: server.tag },
    ...(settings.preventDnsLeaks ? [{ type: "field", port: "53,853", network: "tcp,udp", outboundTag: server.tag }] : []),
    // Probe the selected VPN even when application/domain rules bypass it.
    { type: "field", inboundTag: [TUNNEL_HEALTH_TAG], outboundTag: server.tag },
    ...(processBypass
      ? [{ type: "field", process: processes, network: "tcp,udp", outboundTag: "direct", ruleTag: "process-bypass" }]
      : []),
    { type: "field", ip: LOCAL_CIDRS, outboundTag: "direct" },
    ...lte.rules,
    ...(includedAppRule ? [includedAppRule] : []),
    ...(settings.splitTunnelMode === "only" ? [{ type: "field", network: "tcp,udp", outboundTag: "direct" }] : []),
    ...(proxyDomains.length ? [{ type: "field", domain: unique(proxyDomains), outboundTag: server.tag }] : []),
    ...(profile.directCidrs.length ? [{ type: "field", ip: profile.directCidrs, outboundTag: "direct" }] : []),
    ...(directDomains.length ? [{ type: "field", domain: unique(directDomains), outboundTag: "direct" }] : []),
    ...(settings.routingMode === "bypassRu" ? [
      { type: "field", domain: RUSSIAN_GEOSITES, outboundTag: "direct" },
      { type: "field", ip: russianCidrs, outboundTag: "direct" },
    ] : []),
  ];
  if (settings.routingMode === "blockedOnly" && settings.splitTunnelMode !== "only") {
    rules.push({ type: "field", network: "tcp,udp", outboundTag: "direct" });
  }

  const dohHost = settings.useDoh ? DOH_HOSTS[settings.dnsServer] : undefined;
  const dnsServers = settings.useDoh
    ? [`https://${dohHost ?? settings.dnsServer}/dns-query`]
    : [settings.dnsServer];
  if (settings.useDoh && settings.dnsServer === "1.1.1.1") dnsServers.push("https://8.8.8.8/dns-query");
  const config = withServiceRoutes({
    // Temporary bypass diagnostics: Xray emits ruleTag hits (including tcp:/udp:)
    // at info level. Keep ordinary connections at the existing warning level.
    log: { loglevel: "none" },
    api: { tag: "levik-api", listen: XRAY_STATS_ENDPOINT, services: ["StatsService"] },
    dns: {
      tag: "levik-dns",
      ...(dohHost ? { hosts: { [dohHost]: settings.dnsServer } } : {}),
      servers: [
        ...(bootstrapDomains.length ? [{ address: "https+local://1.1.1.1/dns-query", domains: bootstrapDomains.map((domain) => `full:${domain}`), skipFallback: true, finalQuery: true }] : []),
        ...dnsServers,
      ],
      queryStrategy: "UseIP",
    },
    inbounds: [tunInbound(settings.dnsServer), {
      tag: TUNNEL_HEALTH_TAG, listen: "127.0.0.1", port: TUNNEL_HEALTH_PORT,
      protocol: "http", settings: { allowTransparent: false },
    }],
    outbounds: [
      selectedOutbound,
      ...lte.outbounds,
      { tag: "direct", protocol: "freedom", settings: { domainStrategy: "UseIP" } },
      ...(settings.antiDpiEnabled && !server.tuic && server.outbound.protocol !== "hysteria" ? [{
        tag: "levik-fragment",
        protocol: "freedom",
        streamSettings: { sockopt: { domainStrategy: "ForceIP" } },
        settings: {
          domainStrategy: "AsIs",
          fragment: {
            packets: settings.antiDpiPackets,
            length: settings.antiDpiLength,
            interval: settings.antiDpiInterval,
          },
        },
      }] : []),
      { tag: "levik-block", protocol: "blackhole", settings: {} },
    ],
    routing: { domainStrategy: "IPIfNonMatch", domainMatcher: "hybrid", rules },
    policy: { system: { statsInboundDownlink: true, statsInboundUplink: true, statsOutboundDownlink: true, statsOutboundUplink: true } },
    stats: {},
  }, { policy: profile.serviceRoutes, selected: server, servers: profile.servers,
    automaticServer: settings.automaticServer,
    ...(settings.splitTunnelMode === "only" ? { onlyProcesses: processes, insertionIndex: includedAppRule ? rules.indexOf(includedAppRule) : rules.length } : {}), directTag: "direct",
    prepareOutbound: (candidate) => withEndpointResolution(withXhttpMux(withAntiDpi(candidate, settings), muxHosts)) });
  if (!settings.antiDpiEnabled) {
    applyRemoteTlsFragment(config, fragmentSniHosts, [server.tag, ...(compiledServiceRoutes(config)?.probes.map(({ tag }) => tag) ?? [])]);
  }
  return config;
}

function withAntiDpi(server: TunnelServer, settings: AppSettings): Record<string, unknown> {
  if (!settings.antiDpiEnabled || server.outbound.protocol === "hysteria") return server.outbound;
  const outbound = structuredClone(server.outbound);
  const existingStream = isRecord(outbound.streamSettings) ? outbound.streamSettings : {};
  const existingSockopt = isRecord(existingStream.sockopt) ? existingStream.sockopt : {};
  outbound.streamSettings = {
    ...existingStream,
    sockopt: { ...existingSockopt, dialerProxy: "levik-fragment" },
  };
  return outbound;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function bindXrayOutboundInterface(config: Record<string, unknown>, interfaceName: string): Record<string, unknown> {
  const bound = structuredClone(config);
  if (Array.isArray(bound.inbounds)) {
    for (const inbound of bound.inbounds) {
      if (isRecord(inbound) && inbound.protocol === "tun" && isRecord(inbound.settings)) {
        // Applies to TCP, UDP and Xray's local DNS sockets; never bind to TUN.
        inbound.settings.autoOutboundsInterface = interfaceName;
      }
    }
  }
  if (Array.isArray(bound.outbounds)) {
    for (const outbound of bound.outbounds) {
      if (isRecord(outbound) && outbound.tag === "direct" && outbound.protocol === "freedom") {
        // Explicit direct binding also uses the destination address family for
        // UDP sockets. sendThrough would unnecessarily pin a DHCP IP/family.
        outbound.streamSettings = { sockopt: { interface: interfaceName } };
      }
    }
  }
  return bound;
}

export function tunInbound(dnsServer: string): Record<string, unknown> {
  return {
    tag: "levik-tun-in",
    protocol: "tun",
    settings: {
      name: "LevikVPN",
      desc: "Levik VPN",
      mtu: 1500,
      gateway: ["10.89.0.1/30", "fdfe:89::1/126"],
      dns: [dnsServer],
      autoSystemRoutingTable: FULL_TUN_ROUTES,
      autoOutboundsInterface: "auto",
    },
    sniffing: { enabled: true, destOverride: ["http", "tls", "quic"], routeOnly: true },
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

// Resolve the outer VPN hostname with a narrowly scoped direct DoH bootstrap.
// The system resolver is deliberately blocked while the kill switch is active.
function endpointDomains(outbound: Record<string, unknown>): string[] {
  const settings = isRecord(outbound.settings) ? outbound.settings : {};
  const endpoints: unknown[] = [settings, ...(Array.isArray(settings.vnext) ? settings.vnext : []), ...(Array.isArray(settings.servers) ? settings.servers : [])];
  return unique(endpoints.flatMap((endpoint) => isRecord(endpoint) && typeof endpoint.address === "string" && !isIP(endpoint.address) ? [endpoint.address] : []));
}
function withEndpointResolution(outbound: Record<string, unknown>): Record<string, unknown> {
  const copy = structuredClone(outbound);
  const stream = isRecord(copy.streamSettings) ? copy.streamSettings : {};
  const sockopt = isRecord(stream.sockopt) ? stream.sockopt : {};
  copy.streamSettings = { ...stream, sockopt: { ...sockopt, domainStrategy: "ForceIP" } };
  return copy;
}
