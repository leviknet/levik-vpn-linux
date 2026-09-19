# Levik VPN для Linux

<p align="center">
  <img src="build/icon.png" alt="Логотип Levik VPN" width="160" height="160" />
</p>

<p align="center">
  Официальный GUI-клиент Levik VPN для операционных систем Linux (Ubuntu, Debian, Fedora, Arch и др.).<br />
  Быстрый, безопасный, с полной поддержкой управления только с клавиатуры и открытым исходным кодом.
</p>

<p align="center">
  <a href="https://github.com/leviknet/levik-vpn-linux/releases/latest/download/LevikVPN-Linux-x64.AppImage">Скачать AppImage</a> ·
  <a href="https://github.com/leviknet/levik-vpn-linux/releases/latest/download/LevikVPN-Linux-x64.deb">Скачать .deb</a> ·
  <a href="https://github.com/leviknet/levik-vpn-linux/releases/latest">Все релизы</a> ·
  <a href="https://leviknet.com">Официальный сайт</a> ·
  <a href="https://t.me/leviksupportbot">Поддержка</a>
</p>

<p align="center">
  <a href="https://github.com/leviknet/levik-vpn-linux/actions/workflows/linux-release.yml">
    <img src="https://github.com/leviknet/levik-vpn-linux/actions/workflows/linux-release.yml/badge.svg" alt="Linux build" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="Лицензия AGPL-3.0" />
  </a>
  <a href="https://github.com/leviknet/levik-vpn-linux/releases/latest">
    <img src="https://img.shields.io/github/v/release/leviknet/levik-vpn-linux?color=green&label=release" alt="Последний релиз" />
  </a>
</p>

## Возможности приложения

- **Быстрое подключение**: включение и выключение VPN в один клик или нажатием клавиши <kbd>Space</kbd> / <kbd>Enter</kbd>.
- **Полноценный системный TUN**: маршрутизация TCP, UDP и игрового трафика через виртуальный сетевой интерфейс `LevikVPN`.
- **Продвинутая клавиатурная доступность**: приложение на 100% управляется без мыши — фокус не теряется при обновлениях данных, поддерживаются горячие клавиши и навигация стрелками.
- **Умный выбор серверов**: автоматический выбор узла с наименьшим пингом, поиск по странам и городам, добавление в избранное.
- **Атомарный Kill Switch**: защита от утечек на уровне ядра Linux через таблицы `nftables` (блокирует трафик мимо туннеля даже при аварийном завершении процессов).
- **Защита от DNS-утечек**: интеграция с `systemd-resolved` (`resolvectl`) и `openresolv` / `resolvconf`.
- **Раздельное туннелирование**: возможность исключать определенные Linux-процессы из VPN или направлять через VPN только выбранные программы.
- **Поддержка современных протоколов**: VLESS (Reality), Hysteria 2, Trojan через официальное ядро Xray-core v26.7.28.
- **Оформление и темы**: системная, тёмная, светлая и глубокая AMOLED-тема, а также цветовой индикатор в системном трее.
- **OTA-обновления**: автоматическая проверка и установка обновлений напрямую из GitHub Releases.

## Установка

### Вариант 1. Установка .deb пакета (Debian / Ubuntu / Linux Mint)

Скачайте `.deb` пакет со страницы [последнего релиза](https://github.com/leviknet/levik-vpn-linux/releases/latest):

```bash
sudo apt install ./LevikVPN-Linux-x64.deb
```

> [!NOTE]
> Пакет автоматически настроит необходимые права доступа для песочницы Electron (`chrome-sandbox`), профиль AppArmor и сетевые разрешения для ядра Xray (`cap_net_admin,cap_net_bind_service+ep`).

### Вариант 2. Портативный AppImage (любой дистрибутив Linux)

1. Скачайте `LevikVPN-Linux-x64.AppImage` из [релизов](https://github.com/leviknet/levik-vpn-linux/releases/latest).
2. Сделайте файл исполняемым и запустите:

```bash
chmod +x LevikVPN-Linux-x64.AppImage
./LevikVPN-Linux-x64.AppImage
```

*(Для работы AppImage на некоторых дистрибутивах может потребоваться пакет `fuse2` или `libfuse2`).*

При первом подключении к VPN системный агент PolicyKit (`pkexec`) запросит пароль администратора один раз за сеанс для безопасной настройки виртуального сетевого интерфейса и правил маршрутизации. **Никогда не запускайте само приложение через `sudo`**.

## Управление с клавиатуры

Клиент разработан с первоклассной поддержкой доступности и позволяет полноценно пользоваться всеми функциями только с клавиатуры:

| Клавиши | Действие |
| --- | --- |
| <kbd>Tab</kbd> / <kbd>Shift</kbd> + <kbd>Tab</kbd> | Последовательный переход между всеми элементами интерфейса |
| <kbd>Enter</kbd> / <kbd>Space</kbd> | Активация кнопки, переключение тумблера настроек или выбор сервера |
| <kbd>Ctrl</kbd> + <kbd>1</kbd> .. <kbd>4</kbd> | Быстрое переключение вкладок: Главная, Серверы, Статистика, Профиль |
| <kbd>/</kbd> | Быстрый переход в строку поиска серверов (или процессов в диалоге) |
| <kbd>↑</kbd> / <kbd>↓</kbd>, <kbd>Home</kbd> / <kbd>End</kbd> | Навигация по спискам серверов, устройств и процессов |
| <kbd>Escape</kbd> | Закрытие модального диалога (с возвратом фокуса на кнопку вызова) |

Фокус ввода имеет четкую визуальную подсветку (`:focus-visible`) во всех цветовых схемах и **не сбрасывается** при фоновом обновлении сетевой статистики или статуса туннеля.

## Открытый исходный код

В данном репозитории находится исключительно Linux-клиент. Здесь нет серверного бэкенда, секретов, ключей подписи или персональных данных.

Структура исходного кода:

```text
build/          скрипты сборки пакетов, иконки и правила deb
docs/           архитектурная документация и отчеты о валидации
native/         безопасный привилегированный хелпер сети и манифест Xray
scripts/        скрипты компиляции, загрузки ядра и smoke-тестов
src/main/       главный процесс Electron, управление VPN, nftables и DNS
src/preload/    изолированный мост между Node.js и окном рендера
src/renderer/   интерфейс, стили и модуль клавиатурной доступности
src/shared/     общие TypeScript-контракты и модели данных
tests/          модульные и интеграционные тесты (Vitest и Python)
```

## Сборка из исходного кода

Для локальной сборки потребуются **Node.js 22+**, **npm** и **Python 3.9+**:

```bash
# 1. Установка зависимостей
npm ci

# 2. Загрузка и верификация официального ядра Xray Linux x64
npm run download:xray

# 3. Проверка типов и линтинг
npm run lint

# 4. Сборка проекта (esbuild)
npm run build

# 5. Запуск тестов (Vitest и Python)
npm test

# 6. Запуск в режиме разработки
npm start

# 7. Сборка готовых пакетов (.deb и .AppImage)
npm run package:linux
```

Собранные бинарные файлы появятся в каталоге `release/`.

## Автоматические релизы

Каждый пуш в ветку `main` запускает пайплайн GitHub Actions [`.github/workflows/linux-release.yml`](.github/workflows/linux-release.yml). Он выполняет:
- Проверку типов, сборку и запуск тестов;
- Тестирование реального TUN-интерфейса и правил firewall в изолированном сетевом пространстве Linux;
- Формирование пакетов `.deb` и `.AppImage`;
- Расчет контрольных сумм `SHA256SUMS.txt`;
- Публикацию релиза в GitHub Releases с поддержкой автоматических OTA-обновлений.

## Безопасность и конфиденциальность

- Все сессионные данные и ключи хранятся в защищённом системном хранилище (GNOME Keyring / KWallet через Electron SafeStorage). Небезопасное хранение в открытом тексте блокируется.
- Привилегированный хелпер не выполняет произвольных шелл-команд: взаимодействие происходит через бинарные списки аргументов по изолированному каналу `stdio`.
- Подробные политики и контакты для сообщений об уязвимостях описаны в [SECURITY.md](SECURITY.md).

## Лицензия

Исходный код Levik VPN для Linux распространяется под лицензией [GNU AGPLv3](LICENSE).
Уведомления о сторонних компонентах и их лицензиях доступны в [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
