# Notion Data Loader

Парсер контенту з Notion сторінок у JSON-файл для сайту курсу.

---

## 🚀 Як завантажити курс

### 1. Налаштування `settings.py`

Відкрийте файл `settings.py` і змініть параметри:

```python
# URL головної сторінки Notion курсу
NOTIONS_URL = "https://your-notion-page-url..."

# Версія збірки (змініть на нову, наприклад 1.0.1)
VERSION = "1.0.1"

# Мова контенту (UA, EN тощо)
LANGUAGE = "UA"
```

### 2. Запустіть батнік

```
start.bat
```

Скрипт автоматично:
1. Встановить залежності (`playwright`, `beautifulsoup4`, `requests`)
2. Встановить браузер Chromium для Playwright
3. Зкраулить всі посилання сторінок Notion
4. Завантажить HTML кожної сторінки
5. Сформує JSON-файл контенту

⏱ **Час виконання:** 5–15 хвилин залежно від ПК та швидкості інтернету.

### 3. Результат

Після завершення з'явиться файл:  
`content_{VERSION}_{LANGUAGE}.json`

Наприклад: `content_1.0.1_UA.json`

- Перше значення (`content`) — префікс
- Друге значення (`1.0.1`) — версія яку вказали в `VERSION`
- Третє значення (`UA`) — мова з `LANGUAGE`

### 4. Розміщення на сайті

1. Перемістіть файл у папку `app/data/`
2. Додайте його в масив у файлі `app/data/manifest.json` через кому:

```json
{
    "files": [
        "content_1.0.0_UA.json",
        "content_1.0.1_UA.json"
    ]
}
```

---

## 📄 Структура JSON-файлу

Файл має деревоподібну структуру:

```json
{
  "title": "Назва сторінки",
  "url": "https://notion-url...",
  "content": "Markdown контент сторінки",
  "children": [
    {
      "title": "Дочірня сторінка",
      "url": "...",
      "content": "...",
      "children": []
    }
  ]
}
```

Поле `content` містить Markdown + кастомні HTML-теги.

---

## 🏷 Кастомні теги та форматування

Під час парсингу Notion HTML → Markdown додаються кастомні елементи:

### Notion-блоки → Markdown

| Notion клас                       | Результат                              |
|----------------------------------|----------------------------------------|
| `notion-header-block`            | `# Заголовок`                          |
| `notion-sub_header-block`        | `## Підзаголовок`                      |
| `notion-sub_sub_header-block`    | `### Підпідзаголовок`                  |
| `notion-text-block`              | Абзац тексту                           |
| `notion-bulleted_list-block`     | `- елемент списку`                     |
| `notion-numbered_list-block`     | `1. елемент списку`                    |
| `notion-to_do-block`             | `- [x] виконано` / `- [ ] не виконано` |
| `notion-toggle-block`            | `- текст тоглу`                        |
| `notion-quote-block`             | `> цитата`                             |
| `notion-divider-block`           | `---`                                  |
| `notion-table-block`             | Markdown-таблиця `| col | col |`       |
| `notion-inline-code-container`   | `` `інлайн код` ``                     |

### Кастомний код-блок

Якщо Notion використовує підсвітку синтаксису (token класи):

```html
<pre><code><span class="token keyword">const</span> x = <span class="token number">42</span></code></pre>
```

Якщо без підсвітки — стандартний Markdown:

````
```
plain code here
```
````

### Кастомний Callout (виноска)

Callout зберігається як HTML-блок з кольором та іконкою:

```html
<div class="callout callout-blue">
  <span class="callout-icon">💬</span>
  <div class="callout-md">Текст виноски (MD з екранізацією &lt; &gt; &amp;)</div>
</div>
```

**Доступні кольори:**
- `callout-blue` — 💬 Синій (bluBacSec)
- `callout-green` — ✅ Зелений (greBacSec)
- `callout-orange` — ⚠️ Оранжевий (oraBacSec)
- `callout-yellow` — 💡 Жовтий (yelBacSec)
- `callout-red` — 🔴 Червоний (redBacSec)
- `callout-purple` — 🟣 Фіолетовий (purBacSec)
- `callout-default` — Прозорий

Текст всередині `callout-md` — це Markdown з екранізованими HTML-символами (`&lt;`, `&gt;`, `&amp;`). На клієнті його потрібно парсити через `marked.parse()`.

### Таблиці

Notion таблиці конвертуються в стандартний Markdown:

```
| Колонка 1 | Колонка 2 |
| --- | --- |
| Значення | Значення |
```

Спецсимвол `|` у тексті комірок екранується як `\|`.

---

## 🔧 Утиліти на клієнті (app.js)

### `normalizeSpaces(text)`

Нормалізує пробіли та форматування перед рендерингом:

- `&nbsp;` та `\u00a0` → звичайний пробіл
- HTML-ентіті (`&amp;`, `&lt;`, `&gt;`, `&quot;`) → символи
- **Фікс bold:** `**текст` → `** текст` (додає пробіл після `**` де потрібно)
- **Фікс списків:** `-**bold` → `- **bold`, `1.**bold` → `1. **bold`
- **Фікс емодзі:** `💬**` → `💬 **`

Потрібна тому, що Notion іноді "склеює" bold-маркери з текстом без пробілів.

### `stripMarkdown(md)`

Очищає Markdown до чистого тексту (для пошуку):

- Видаляє кодові блоки ` ``` ` та інлайн-код `` ` ``
- Видаляє посилання `[text](url)`
- Видаляє HTML-теги `<tag>`
- Видаляє заголовки `# ## ###`
- Видаляє bold/italic `** __ ~~`
- Видаляє роздільники `---`
- Нормалізує пробіли

Використовується для повнотекстового пошуку — поміщається в `plainContent` кожної сторінки.

---

## 📁 Якщо хочете прибрати всю кастомну структуру

Якщо потрібен чистий текст без кастомних HTML-тегів:

1. Використайте функцію `stripMarkdown()` з `app.js`
2. Або вручну замініть у JSON-файлі:
   - `<div class="callout...">...</div>` → текст
   - `<pre><code>...</code></pre>` → текст або ` ```код``` `
   - `<span class="callout-icon">...</span>` → видалити
   - `<div class="callout-md">...</div>` → текст

Це перетворить файл у стандартний Markdown без будь-яких HTML-вставок.
