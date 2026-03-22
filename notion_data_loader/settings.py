"""
Файл налаштувань проєкту Notion Course Bot.
Всі основні параметри зберігаються тут.
"""

# URL головної сторінки Notion курсу
NOTIONS_URL = "https://spiky-cayenne-d0e.notion.site/Claude-Code-3288805cdaf781c5b6feddfa6b105ac9"

# Версія збірки контенту
VERSION = "1.0.0"

# Мова контенту
LANGUAGE = "UA"

# ═══════════════════════════════════════════════
# Похідні параметри (автоматично обчислюються)
# ═══════════════════════════════════════════════

# Базовий домен Notion (витягується з URL)
BASE_DOMAIN = NOTIONS_URL.split("//")[1].split("/")[0]

# Назва фінального файлу контенту
CONTENT_FILENAME = f"content_{VERSION}_{LANGUAGE}.json"

# Тимчасова папка для всіх проміжних файлів (лінки + HTML сторінки)
TEMP_DIR = "temp"

# Файл з деревом посилань (зберігається в temp/)
LINKS_FILENAME = "notion_links.json"
