#!/usr/bin/python3
"""Run real TUIC traffic between two disposable Linux network namespaces."""
import importlib.util
import json
import os
from pathlib import Path
import selectors
import socket
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("helper", ROOT / "native/levik-network.py")
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)
VENDOR = ROOT / "vendor/trusttunnel/linux-x64/sing-box"
UPLINK = "levik-test-up"
PEER = "levik-test-peer"
CLIENT_IP, SERVER_IP, ECHO_IP = "192.0.2.2", "192.0.2.1", "198.51.100.1"
TUIC_PORT, ECHO_PORT = 10443, 48195
SERVER_NAME = "tuic.levik.test"
AUTH = {"uuid": "123e4567-e89b-42d3-a456-426614174000", "password": "local-test-password"}
PLACEHOLDER = "00000000-0000-4000-8000-000000000000"
PAYLOAD = b"levik-tuic-loopback-test"


def generate_ca(directory, name):
    helper.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                       "-days", "1", "-subj", f"/CN={name}", "-addext", "basicConstraints=critical,CA:TRUE",
                       "-keyout", str(directory / f"{name}.key"), "-out", str(directory / f"{name}.pem")])


def generate_certificate(directory):
    generate_ca(directory, "test-ca")
    generate_ca(directory, "wrong-ca")
    with (directory / "leaf.ext").open("w") as extensions:
        extensions.write(f"subjectAltName=DNS:{SERVER_NAME}\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n")
    helper.run(["openssl", "req", "-new", "-newkey", "rsa:2048", "-nodes",
                "-subj", f"/CN={SERVER_NAME}", "-keyout", str(directory / "leaf.key"), "-out", str(directory / "leaf.csr")])
    helper.run(["openssl", "x509", "-req", "-in", str(directory / "leaf.csr"), "-CA", str(directory / "test-ca.pem"),
                "-CAkey", str(directory / "test-ca.key"), "-CAcreateserial", "-days", "1", "-extfile", str(directory / "leaf.ext"),
                "-out", str(directory / "leaf.pem")])


def serve_peer(directory):
    print("namespace", flush=True)
    if sys.stdin.readline().strip() != "start":
        return
    helper.run(["ip", "link", "set", "lo", "up"])
    helper.run(["ip", "addr", "add", SERVER_IP + "/30", "dev", PEER])
    helper.run(["ip", "addr", "add", ECHO_IP + "/32", "dev", PEER])
    helper.run(["ip", "link", "set", PEER, "up"])
    server_config = {"log": {"disabled": True}, "inbounds": [
        {"type": "tuic", "tag": "test-tuic", "listen": SERVER_IP, "listen_port": TUIC_PORT, "users": [AUTH],
         "tls": {"enabled": True, "alpn": ["h3"], "certificate_path": str(directory / "leaf.pem"),
                 "key_path": str(directory / "leaf.key")}}], "outbounds": [{"type": "direct", "tag": "direct"}]}
    config_path = directory / "server.json"
    config_path.write_text(json.dumps(server_config))
    core = subprocess.Popen([str(VENDOR), "run", "-c", str(config_path)], stdout=subprocess.DEVNULL)
    try:
        with socket.socket() as tcp, socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp, selectors.DefaultSelector() as selector:
            tcp.bind((ECHO_IP, ECHO_PORT))
            tcp.listen()
            udp.bind((ECHO_IP, ECHO_PORT))
            selector.register(tcp, selectors.EVENT_READ)
            selector.register(udp, selectors.EVENT_READ)
            selector.register(sys.stdin, selectors.EVENT_READ)
            for _ in range(60):
                if core.poll() is not None:
                    raise RuntimeError("Test TUIC server failed to start")
                if f"{SERVER_IP}:{TUIC_PORT}" in helper.run(["ss", "-lun"]).stdout.decode():
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError("Test TUIC server did not bind")
            print("ready", flush=True)
            while True:
                for key, _ in selector.select():
                    if key.fileobj is sys.stdin:
                        return
                    if key.fileobj is tcp:
                        connection, _ = tcp.accept()
                        with connection:
                            connection.settimeout(3)
                            connection.sendall(connection.recv(1024))
                    else:
                        message, address = udp.recvfrom(1024)
                        udp.sendto(message, address)
    finally:
        core.terminate()
        core.wait(timeout=5)


def expect_peer(process, message):
    with selectors.DefaultSelector() as selector:
        selector.register(process.stdout, selectors.EVENT_READ)
        if not selector.select(10) or process.stdout.readline().strip() != message:
            raise RuntimeError(f"TUIC test namespace failed to report {message}")


def xray_config():
    return {"log": {"loglevel": "none"}, "inbounds": [
        {"tag": "levik-tun-in", "protocol": "tun", "settings": {
            "name": helper.TUN, "mtu": 1500, "gateway": ["10.89.0.1/30"], "dns": ["1.1.1.1"],
            "autoSystemRoutingTable": ["0.0.0.0/1", "128.0.0.0/1"], "autoOutboundsInterface": UPLINK}},
        {"tag": "levik-health", "listen": "127.0.0.1", "port": 47186, "protocol": "http", "settings": {}}],
        "outbounds": [{"tag": "main", "protocol": "vless", "settings": {"vnext": [
            {"address": "127.0.0.1", "port": 1, "users": [{"id": PLACEHOLDER, "encryption": "none"}]}]}}]}


def tcp_echo():
    with socket.create_connection((ECHO_IP, ECHO_PORT), timeout=5) as client:
        client.sendall(PAYLOAD)
        with client.makefile("rb") as stream:
            return stream.read(len(PAYLOAD))


def test_client(directory):
    helper.STATE = directory / "state"
    helper.CORE = directory / "core"
    helper.STATE.mkdir()
    account = helper.install_core(ROOT / "vendor/xray/linux-x64")
    assert helper.install_trust_tunnel(VENDOR), "Pinned sing-box failed verification"
    for quic in (False, True):
        trust = helper.trust_tunnel_config({"address": SERVER_IP, "port": TUIC_PORT, "username": "a" * 32,
            "password": "b" * 43, "serverName": SERVER_NAME, "quic": quic}, UPLINK, 55125, AUTH["uuid"])
        helper.run([str(VENDOR), "check", "-c", "stdin"], json.dumps(trust).encode())

    network = helper.Network(account, True)
    endpoint = {**AUTH, "address": SERVER_IP, "port": TUIC_PORT, "serverName": SERVER_NAME, "alpn": ["h3"],
                "congestionControl": "bbr", "udpRelayMode": "native", "caCertificatePem": (directory / "test-ca.pem").read_text()}
    try:
        network.firewall(True)
        network.command({"command": "start", "config": xray_config(), "tuic": endpoint})
        sidecar = network.sidecar
        assert helper.interface_exists()
        assert f"dev {helper.TUN}" in helper.run(["ip", "-4", "route", "get", ECHO_IP]).stdout.decode()
        assert tcp_echo() == PAYLOAD
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp:
            udp.settimeout(5)
            udp.sendto(PAYLOAD, (ECHO_IP, ECHO_PORT))
            assert udp.recv(len(PAYLOAD)) == PAYLOAD
        network.stop()
        assert sidecar.poll() is not None and not helper.interface_exists()
        assert helper.nft_exists(helper.TABLE)

        endpoint["caCertificatePem"] = (directory / "wrong-ca.pem").read_text()
        network.command({"command": "start", "config": xray_config(), "tuic": endpoint})
        try:
            rejected = tcp_echo()
        except OSError:
            rejected = b""
        assert not rejected, "TUIC accepted a different trust anchor"
    finally:
        network.stop()
        network.firewall(False)


def main():
    if os.geteuid() != 0 or os.readlink("/proc/self/ns/net") == os.readlink("/proc/1/ns/net"):
        raise SystemExit("Run as root inside a separate Linux network namespace")
    if len(sys.argv) == 3 and sys.argv[1] == "--peer":
        serve_peer(Path(sys.argv[2]))
        return
    with tempfile.TemporaryDirectory(prefix="levik-tuic-smoke-") as temporary:
        directory = Path(temporary)
        directory.chmod(0o755)  # The dropped core UID must reach its verified binaries.
        generate_certificate(directory)
        peer = subprocess.Popen(["unshare", "--net", sys.executable, __file__, "--peer", temporary],
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        try:
            expect_peer(peer, "namespace")
            helper.run(["ip", "link", "set", "lo", "up"])
            helper.run(["ip", "link", "add", UPLINK, "type", "veth", "peer", "name", PEER])
            helper.run(["ip", "link", "set", PEER, "netns", str(peer.pid)])
            helper.run(["ip", "addr", "add", CLIENT_IP + "/30", "dev", UPLINK])
            helper.run(["ip", "link", "set", UPLINK, "up"])
            helper.run(["ip", "route", "add", "default", "via", SERVER_IP, "dev", UPLINK])
            peer.stdin.write("start\n")
            peer.stdin.flush()
            expect_peer(peer, "ready")
            test_client(directory)
        finally:
            peer.stdin.close()
            try:
                peer.wait(timeout=6)
            except subprocess.TimeoutExpired:
                peer.kill()
                peer.wait(timeout=3)
    print("Linux integration passed: TUIC TCP/UDP, pinned TLS, Kill Switch, sidecar cleanup, TrustTunnel config")


if __name__ == "__main__":
    main()
