<div align="center">

# agy.studio

Редактор тем, глассморфизма, обоев и шрифтов для **Antigravity 2.0**.

[![Node.js](https://img.shields.io/badge/node-18%2B-18181b?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/deps-0-18181b?style=for-the-badge)](package.json)
[![Platforms](https://img.shields.io/badge/win%20%7C%20mac%20%7C%20linux-18181b?style=for-the-badge)](README.ru.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-18181b?style=for-the-badge)](LICENSE)

[English](README.md) · **Русский**

<br />

<img src="assets/demo.gif" alt="agy.studio live preview" width="880" />

</div>

---

Настраивает цвета, стекло, меню выбора моделей, свои обои/GIF и шрифты в Antigravity 2.0. Все правки пишутся в `~/.antigravity-theme/theme.css` и применяются в открытом Antigravity на лету без перезапуска.

Ноль внешних зависимостей — работает на чистом Node.js 18+.

## Скриншоты

<table>
  <tr>
    <td width="50%">
      <img src="assets/glass-models.png" alt="Стеклянное меню выбора моделей" />
    </td>
    <td width="50%">
      <img src="assets/crimson-colors.png" alt="Редактор палитры" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="assets/emerald-chat.png" alt="Вид чата со стеклом" />
    </td>
    <td width="50%">
      <img src="assets/antigravity-live.png" alt="Результат в Antigravity" />
    </td>
  </tr>
</table>

## Что умеет

- **Стекло отдельно для каждой панели**: плотность, блюр и контур для меню моделей/попапов, сайдбара, поля ввода, шапки и блоков кода. Шесть материалов (`Liquid`, `Frosted`, `Crystal`, `Acrylic`, `Neon`, `Matte`).
- **Цвета и моно-генератор**: ручная настройка палитры или перекраска всего интерфейса из одного цвета.
- **Свои фоны и GIF**: загрузка PNG, JPG, WebP или анимированных GIF с настройкой блюра, яркости, вуали и виньетки, либо 3-цветный градиент.
- **Шрифты**: подтягивает установленные шрифты Windows и позволяет загружать `.ttf`, `.otf`, `.woff`, `.woff2` отдельно для UI и кода.
- **Автоязык**: сам определяет русский или английский по языку системы (`?lang=ru` / `?lang=en` для ручного переключения).
- **Патч и откат в 1 клик**: перед первым патчем сохраняет бэкап `resources/app.asar.original.bak`.

## Запуск

Нужен **Node.js 18+** (Windows, macOS или Linux).

Запуск одной командой без клонирования:

```bash
npx github:an1zy/agy-studio
```

Или локально:

```bash
git clone https://github.com/an1zy/agy-studio.git
cd agy-studio
npm start
```

На Windows также можно просто запустить **`start.bat`** — откроется отдельным окном приложения без лишней консоли.

1. Выбери тему или настрой цвета, стекло, обои и шрифты в предпросмотре.
2. Нажми **Применить патч** вверху. Если Antigravity открыт, он сам аккуратно перезапустится один раз.
3. Дальше все изменения применяются в реальном времени.

### CLI

```bash
npm start            # открыть окно студии
npm run serve        # запустить только сервер (http://127.0.0.1:47921)
npm run patch        # пропатчить и перезапустить Antigravity
npm run restore      # вернуть оригинальный app.asar из бэкапа
npm run status       # статус установки и патча
npm test             # прогнать тесты ASAR, CSS и сервера
```

## Как работает патч

`lib/asar.js` пересобирает `resources/app.asar`, добавляет `dist/themeInjector.js`, дописывает одну строку подключения в `dist/main.js` и пересчитывает SHA-256 хеши. Инжектор следит за `~/.antigravity-theme/theme.css` и применяет его через стандартный Electron API `insertCSS(..., { cssOrigin: 'user' })`.

- Временно отключить тему можно тумблером **Активна** в тулбаре.
- Полностью вернуть оригинал — кнопкой **Сбросить** (или `npm run restore`).
- После обновлений Antigravity твои темы, обои и шрифты в `~/.antigravity-theme/` остаются на месте — достаточно снова нажать **Применить патч**.

## Лицензия

MIT © [an1zy](https://github.com/an1zy)
