"""
Краулер Notion-сторінок: рекурсивно обходить всі внутрішні посилання
і формує JSON-дерево посилань з назвами сторінок.

Результат: temp/notion_links.json
"""

import sys
import os

# Додаємо батьківську папку до шляху для імпорту settings
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from settings import NOTIONS_URL, BASE_DOMAIN, LINKS_FILENAME, TEMP_DIR

from playwright.sync_api import sync_playwright
import json
import time
import re

# Кореневий каталог проєкту (де лежить settings.py)
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Множина відвіданих URL щоб уникнути циклів
visited = set()


def normalize_url(url: str) -> str:
    """Прибирає якорі (#) і trailing slash, щоб не дублювати сторінки."""
    url = url.split("#")[0].split("?")[0]
    return url.rstrip("/")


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


def extract_page_title(page) -> str:
    """Витягує заголовок сторінки з DOM Notion."""
    try:
        title_el = page.query_selector(
            ".notion-page-content h1, "
            ".notion-page-content h2, "
            "[data-block-id] [placeholder='Untitled'], "
            ".notion-page-block .notranslate, "
            ".notion-selectable h1"
        )
        if title_el:
            text = title_el.inner_text().strip()
            if text and text != "Untitled":
                return text
    except:
        pass

    title = page.title()
    if title and title != "Notion" and title.strip():
        return title.strip()

    return "Untitled"


def extract_internal_links(page) -> list[dict]:
    """
    Витягує всі внутрішні посилання Notion зі сторінки.
    Повертає список dict: {"title": "...", "url": "..."}
    """
    links_data = page.evaluate(f"""
        () => {{
            const domain = "{BASE_DOMAIN}";
            const links = [];
            const seen = new Set();

            document.querySelectorAll('a[href]').forEach(a => {{
                const href = a.href;
                if (!href.includes(domain)) return;

                const cleanUrl = href.split('#')[0].split('?')[0].replace(/\\/$/, '');
                if (seen.has(cleanUrl)) return;
                seen.add(cleanUrl);

                let title = a.innerText?.trim() || a.textContent?.trim() || '';

                if (!title) {{
                    const child = a.querySelector('[data-title], span, div');
                    if (child) title = child.innerText?.trim() || '';
                }}

                if (title && title !== 'Notion') {{
                    links.push({{ title: title, url: cleanUrl }});
                }}
            }});

            return links;
        }}
    """)

    return links_data


def crawl_page(page, url: str, depth: int = 0) -> dict | None:
    """
    Рекурсивно обходить сторінку Notion.
    Повертає dict з назвою сторінки, URL та списком дочірніх сторінок.
    """
    normalized = normalize_url(url)
    if normalized in visited:
        return None
    visited.add(normalized)

    indent = "  " * depth
    print(f"{indent}[{depth}] Opening: {normalized}")

    try:
        page.goto(normalized, timeout=60000)
        page.wait_for_load_state("domcontentloaded")
    except Exception as e:
        print(f"{indent}[ERROR] Navigation: {e}")
        return None

    try:
        page.wait_for_selector(".notion-page-content", timeout=30000)
    except:
        print(f"{indent}[WARN] Content not loaded in 30 sec, skipping.")
        return None

    auto_scroll(page)
    page.wait_for_timeout(2000)

    title = extract_page_title(page)
    print(f"{indent}   Title: {title}")

    links = extract_internal_links(page)
    print(f"{indent}   Links found: {len(links)}")

    children = []
    for link_info in links:
        child_url = normalize_url(link_info["url"])
        if child_url not in visited and child_url != normalized:
            time.sleep(1)
            child_node = crawl_page(page, child_url, depth + 1)
            if child_node:
                children.append(child_node)
            else:
                if child_url not in visited:
                    children.append({
                        "title": link_info["title"],
                        "url": child_url,
                        "children": []
                    })

    node = {
        "title": title,
        "url": normalized,
        "children": children
    }

    return node


def main():
    print("=== Notion Link Crawler ===")
    print(f"Start URL: {NOTIONS_URL}\n")

    # Створюємо папку temp/
    temp_path = os.path.join(PROJECT_ROOT, TEMP_DIR)
    os.makedirs(temp_path, exist_ok=True)

    # Шлях збереження — temp/notion_links.json
    output_path = os.path.join(temp_path, LINKS_FILENAME)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                       "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )
        page = context.new_page()

        tree = crawl_page(page, NOTIONS_URL)

        browser.close()

    if tree:
        with open(output_path, "w", encoding="utf-8") as f:
            json.dump(tree, f, ensure_ascii=False, indent=2)
        print(f"\n[OK] Links saved to: {output_path}")
        print(f"     Total pages: {len(visited)}")
    else:
        print("\n[ERROR] Failed to get data from start page.")
        sys.exit(1)


if __name__ == "__main__":
    main()
