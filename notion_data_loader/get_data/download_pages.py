"""
Завантаження всіх Notion-сторінок у тимчасову папку temp/.

Для кожної сторінки з temp/notion_links.json:
- Відкриває URL через Playwright
- Скролить для lazy-load
- Зберігає повний HTML з усіма стилями та структурою
- Імена файлів формуються з назв сторінок
"""

import sys
import os

# Додаємо батьківську папку до шляху для імпорту settings
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from settings import BASE_DOMAIN, LINKS_FILENAME, TEMP_DIR

from playwright.sync_api import sync_playwright
import json
import re
import time


# Кореневий каталог проєкту (де лежить settings.py)
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def safe_filename(title: str) -> str:
    """Генерує безпечне ім'я файлу з назви сторінки."""
    name = re.sub(r'[<>:"/\\|?*]', '_', title)
    name = re.sub(r'\s+', ' ', name).strip()
    if len(name) > 120:
        name = name[:120]
    return name + ".html"


def flatten_pages(node: dict) -> list[dict]:
    """Розгортає дерево сторінок у плоский список."""
    pages = [{"title": node["title"], "url": node["url"]}]
    for child in node.get("children", []):
        pages.extend(flatten_pages(child))
    return pages


def auto_scroll(page):
    """Автоскрол для завантаження lazy-loaded контенту Notion."""
    page.evaluate("""
        async () => {
            await new Promise((resolve) => {
                let totalHeight = 0;
                const distance = 500;
                const timer = setInterval(() => {
                    window.scrollBy(0, distance);
                    totalHeight += distance;
                    if (totalHeight >= document.body.scrollHeight) {
                        clearInterval(timer);
                        resolve();
                    }
                }, 300);
            });
        }
    """)


def clean_notion_html(page) -> str:
    """
    Витягує HTML сторінки Notion зі збереженням whitespace.

    ВАЖЛИВО: НЕ використовуємо BeautifulSoup для збереження —
    він нормалізує пробіли всередині <span> елементів,
    що ламає форматування коду (табуляція, відступи).

    Використовуємо regex для видалення непотрібних елементів.
    """
    raw_html = page.content()

    # Видаляємо <script>...</script> теги (з вмістом)
    cleaned = re.sub(r'<script\b[^>]*>.*?</script>', '', raw_html, flags=re.DOTALL | re.IGNORECASE)

    # Видаляємо <noscript>...</noscript>
    cleaned = re.sub(r'<noscript\b[^>]*>.*?</noscript>', '', cleaned, flags=re.DOTALL | re.IGNORECASE)

    return cleaned


def download_page(page, url: str, output_path: str) -> bool:
    """Завантажує одну сторінку Notion та зберігає HTML."""
    try:
        page.goto(url, timeout=60000)
        page.wait_for_load_state("domcontentloaded")
    except Exception as e:
        print(f"  [ERROR] Navigation: {e}")
        return False

    try:
        page.wait_for_selector(".notion-page-content", timeout=30000)
    except:
        print(f"  [WARN] Content not loaded in 30 sec")
        return False

    # Подвійний скрол для повного завантаження lazy-load контенту
    auto_scroll(page)
    page.wait_for_timeout(3000)
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(2000)
    auto_scroll(page)
    page.wait_for_timeout(3000)

    html = clean_notion_html(page)

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        f.write(html)

    return True


def main():
    print("=== Notion Page Downloader ===\n")

    temp_path = os.path.join(PROJECT_ROOT, TEMP_DIR)
    links_path = os.path.join(temp_path, LINKS_FILENAME)

    if not os.path.exists(links_path):
        print(f"[ERROR] File not found: {links_path}")
        print("        Run crawl_links.py first!")
        sys.exit(1)

    with open(links_path, "r", encoding="utf-8") as f:
        tree = json.load(f)

    pages = flatten_pages(tree)
    print(f"Total pages: {len(pages)}")
    print(f"Save to: {temp_path}\n")

    # Перевіряємо які файли вже є
    existing = 0
    to_download = []
    for pg in pages:
        fname = safe_filename(pg["title"])
        fpath = os.path.join(temp_path, fname)
        if os.path.exists(fpath):
            existing += 1
        else:
            to_download.append(pg)

    if existing > 0:
        print(f"Already downloaded: {existing}")

    if not to_download:
        print("[OK] All pages already downloaded!")
        return

    print(f"Need to download: {len(to_download)}\n")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1920, "height": 1080},
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                       "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )
        page = context.new_page()

        success = 0
        failed = 0

        for i, pg in enumerate(to_download):
            title = pg["title"]
            url = pg["url"]
            fname = safe_filename(title)
            fpath = os.path.join(temp_path, fname)

            print(f"[{i + 1}/{len(to_download)}] {title}")

            if download_page(page, url, fpath):
                # Перевіряємо якість через regex (без BS4 для збереження whitespace)
                with open(fpath, "r", encoding="utf-8") as f:
                    html = f.read()
                blocks = len(re.findall(r'class="[^"]*notion-selectable[^"]*"', html))
                print(f"  [OK] Saved ({blocks} blocks): {fname}")
                success += 1
            else:
                print(f"  [FAIL] Could not download: {title}")
                failed += 1

            time.sleep(2)  # Антибан пауза

        browser.close()

    print(f"\n{'=' * 50}")
    print(f"[OK] Downloaded: {success}")
    if failed > 0:
        print(f"[FAIL] Errors: {failed}")
        sys.exit(1)
    print(f"Files saved in: {temp_path}")


if __name__ == "__main__":
    main()
