"""
Побудова фінального JSON-файлу контенту курсу у форматі Markdown.

Читає HTML з temp/, конвертує в MD з кастомним Notion-форматуванням.
Результат: content_{VERSION}_{LANGUAGE}.json поруч з settings.py/start.bat

Кастомне форматування:
- notion-code-block -> ```code``` або <pre><code> з підсвіткою
- notion-bulleted_list-block -> - item
- notion-numbered_list-block -> 1. item
- notion-text-block -> paragraph
- notion-header-block -> # heading
- notion-sub_header-block -> ## heading
- notion-sub_sub_header-block -> ### heading
- notion-callout-block -> <div class="callout"> blockquote
- notion-table-block -> | table |
- notion-divider-block -> ---
- notion-toggle-block -> toggle text
- notion-inline-code-container -> `code`
"""

import sys
import os

# Додаємо батьківську папку до шляху для імпорту settings
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from settings import BASE_DOMAIN, LINKS_FILENAME, CONTENT_FILENAME, TEMP_DIR, LANGUAGE

from bs4 import BeautifulSoup, Tag
import json
import re
import html as html_module


# Кореневий каталог проєкту
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def safe_filename(title: str) -> str:
    """Генерує ім'я файлу з назви сторінки."""
    name = re.sub(r'[<>:"/\\|?*]', '_', title)
    name = re.sub(r'\s+', ' ', name).strip()
    if len(name) > 120:
        name = name[:120]
    return name + ".html"


def build_url_to_title_map(node: dict) -> dict:
    """Будує словник URL -> назва сторінки для заміни посилань."""
    url_map = {}
    clean_url = node["url"].split("#")[0].split("?")[0].rstrip("/")
    url_map[clean_url] = node["title"]
    for child in node.get("children", []):
        url_map.update(build_url_to_title_map(child))
    return url_map


def extract_notion_id(url: str) -> str | None:
    """Витягує ID сторінки з Notion URL."""
    parts = url.rstrip("/").split("/")
    if parts:
        last = parts[-1]
        match = re.search(r'([0-9a-f]{32})$', last.replace("-", ""))
        if match:
            return match.group(1)
    return None


def replace_notion_links_in_md(text: str, url_map: dict) -> str:
    """Замінює Notion-посилання у Markdown тексті на [Назва сторінки]."""
    def replace_link(match):
        link_text = match.group(1)
        link_url = match.group(2)

        if link_url.startswith("/"):
            full_url = f"https://{BASE_DOMAIN}{link_url}"
        else:
            full_url = link_url

        clean = full_url.split("#")[0].split("?")[0].rstrip("/")

        if clean in url_map:
            page_title = url_map[clean]
            return f"[{page_title}]"

        if BASE_DOMAIN in full_url:
            link_id = extract_notion_id(full_url)
            if link_id:
                for u, title in url_map.items():
                    if extract_notion_id(u) == link_id:
                        return f"[{title}]"
            return f"[{link_text}]" if link_text else ""

        return match.group(0)

    result = re.sub(r'\[([^\]]*)\]\(([^)]+)\)', replace_link, text)
    return result


# ===============================================
# NOTION HTML -> MARKDOWN PARSER
# ===============================================

def extract_text_from_element(el):
    """
    Рекурсивно витягує текст з Notion-елемента, зберігаючи inline-форматування.
    """
    if isinstance(el, str):
        text = el.replace('\u200b', '')
        text = re.sub(r' {2,}', lambda m: '\u00a0' * len(m.group()), text)
        return text

    if not isinstance(el, Tag):
        return ''

    tag_name = el.name

    if el.get('class') and 'notion-inline-code-container' in el.get('class', []):
        code_text = el.get_text()
        return f'`{code_text}`'

    if tag_name == 'a':
        href = el.get('href', '')
        text = ''.join(extract_text_from_element(c) for c in el.children)
        if href and text:
            return f'[{text}]({href})'
        return text

    if tag_name in ('strong', 'b'):
        text = ''.join(extract_text_from_element(c) for c in el.children)
        return f'**{text}**' if text.strip() else text

    if tag_name in ('em', 'i'):
        text = ''.join(extract_text_from_element(c) for c in el.children)
        return f'*{text}*' if text.strip() else text

    if tag_name == 'span' and el.get('class') and 'notion-enable-hover' in el.get('class', []):
        style = el.get('style', '')
        text = el.get_text()
        if 'font-weight:600' in style or 'font-weight: 600' in style:
            return f'**{text}**'
        if 'font-style:italic' in style or 'font-style: italic' in style:
            return f'*{text}*'
        return text

    if tag_name == 'span':
        parent = el.parent
        if parent and parent.get('class') and 'notion-inline-code-container' in ' '.join(parent.get('class', [])):
            return el.get_text()

    if tag_name == 'br':
        return '\n'

    result = ''
    for child in el.children:
        result += extract_text_from_element(child)

    return result


def extract_leaf_text(block):
    """Витягує текст із content-editable-leaf елемента Notion."""
    leaves = block.select('[data-content-editable-leaf="true"]')
    if not leaves:
        leaves = block.select('.notion-table-cell-text')
    if not leaves:
        return extract_text_from_element(block).strip()

    parts = []
    for leaf in leaves:
        text = extract_text_from_element(leaf)
        parts.append(text)

    combined = ''.join(parts)
    return combined.strip()


def is_inside_callout(block):
    """Перевіряє чи блок знаходиться всередині callout."""
    parent = block.parent
    while parent:
        parent_classes = parent.get('class', []) if isinstance(parent, Tag) else []
        if 'notion-callout-block' in parent_classes:
            return True
        parent = parent.parent
    return False


def parse_notion_block(block, depth=0, inside_callout=False):
    """Парсить один Notion-блок і повертає Markdown-рядок."""
    if not isinstance(block, Tag):
        return ''

    classes = block.get('class', [])
    class_str = ' '.join(classes) if classes else ''

    # HEADER BLOCKS
    if 'notion-header-block' in class_str:
        text = extract_leaf_text(block)
        if text:
            return f'\n# {text}\n'
        return ''

    if 'notion-sub_header-block' in class_str:
        text = extract_leaf_text(block)
        if text:
            return f'\n## {text}\n'
        return ''

    if 'notion-sub_sub_header-block' in class_str:
        text = extract_leaf_text(block)
        if text:
            return f'\n### {text}\n'
        return ''

    # TEXT BLOCK
    if 'notion-text-block' in class_str and 'notion-selectable' in class_str:
        if not inside_callout and is_inside_callout(block):
            return ''
        text = extract_leaf_text(block)
        if text:
            return f'\n{text}\n'
        return ''

    # CODE BLOCK
    if 'notion-code-block' in class_str and 'notion-selectable' in class_str:
        code_leaf = block.select_one('[style*="white-space: pre"]')
        if not code_leaf:
            code_leaf = block.select_one('.notion-code-block .content-editable-leaf-rtl')

        if code_leaf:
            raw_html = code_leaf.decode_contents()
            has_tokens = 'class="token' in raw_html or "class='token" in raw_html

            if has_tokens:
                code_html = ''
                pos = 0
                for m in re.finditer(r'<span\b[^>]*>(.*?)</span>', raw_html, re.DOTALL):
                    before = raw_html[pos:m.start()]
                    before_text = re.sub(r'<[^>]+>', '', before)
                    # Відновлюємо NBSP у звичайні пробіли для коду
                    before_text = before_text.replace('\u00a0', ' ')
                    code_html += html_module.escape(before_text)

                    span_tag = m.group(0)
                    span_text = m.group(1)
                    span_text_clean = re.sub(r'<[^>]+>', '', span_text)
                    # Відновлюємо NBSP у звичайні пробіли для коду
                    span_text_clean = span_text_clean.replace('\u00a0', ' ')

                    cls_match = re.search(r'class="([^"]*)"', span_tag)
                    cls = cls_match.group(1) if cls_match else ''

                    if 'token' in cls:
                        code_html += f'<span class="{cls}">{html_module.escape(span_text_clean)}</span>'
                    else:
                        code_html += html_module.escape(span_text_clean)

                    pos = m.end()

                remaining = raw_html[pos:]
                remaining_text = re.sub(r'<[^>]+>', '', remaining)
                code_html += html_module.escape(remaining_text)
                code_html = code_html.strip()

                if code_html:
                    return f'\n<pre><code>{code_html}</code></pre>\n'
            else:
                code_text = re.sub(r'<[^>]+>', '', raw_html)
                code_text = html_module.unescape(code_text)
                # Відновлюємо NBSP назад у звичайні пробіли
                code_text = code_text.replace('\u00a0', ' ')
                code_text = code_text.strip()
                if code_text:
                    return f'\n```\n{code_text}\n```\n'
        return ''

    # BULLETED LIST
    if 'notion-bulleted_list-block' in class_str:
        if not inside_callout and is_inside_callout(block):
            return ''
        text = extract_leaf_text(block)
        if text:
            indent = '  ' * depth
            return f'{indent}- {text}\n'
        return ''

    # NUMBERED LIST
    if 'notion-numbered_list-block' in class_str:
        if not inside_callout and is_inside_callout(block):
            return ''
        text = extract_leaf_text(block)
        if text:
            indent = '  ' * depth
            return f'{indent}1. {text}\n'
        return ''

    # TO-DO LIST
    if 'notion-to_do-block' in class_str:
        text = extract_leaf_text(block)
        checkbox = block.select_one('[role="checkbox"]')
        checked = checkbox and checkbox.get('aria-checked') == 'true' if checkbox else False
        if text:
            mark = 'x' if checked else ' '
            return f'- [{mark}] {text}\n'
        return ''

    # TOGGLE BLOCK
    if 'notion-toggle-block' in class_str:
        text = extract_leaf_text(block)
        if text:
            indent = '  ' * depth
            return f'{indent}- {text}\n'
        return ''

    # CALLOUT / BLOCKQUOTE
    if 'notion-callout-block' in class_str:
        callout_color = 'default'
        callout_icon = ''

        # Detect color from Notion CSS variables (e.g. var(--c-bluBacSec))
        bg_div = block.select_one('[style*="background"]')
        if bg_div:
            style = bg_div.get('style', '')
            if 'bluBacSec' in style:
                callout_color = 'blue'
            elif 'greBacSec' in style:
                callout_color = 'green'
            elif 'oraBacSec' in style:
                callout_color = 'orange'
            elif 'yelBacSec' in style:
                callout_color = 'yellow'
            elif 'redBacSec' in style:
                callout_color = 'red'
            elif 'purBacSec' in style:
                callout_color = 'purple'
            elif 'transparent' in style:
                callout_color = 'default'

        # Extract icon emoji from <img class="notion-emoji" alt="💬 Callout icon">
        emoji_img = block.select_one('img.notion-emoji')
        if emoji_img:
            alt = emoji_img.get('alt', '')
            if alt:
                icon_part = alt.replace('Callout icon', '').strip()
                if icon_part:
                    callout_icon = icon_part

        inner_blocks = block.select('.notion-selectable')
        lines = []
        for inner in inner_blocks:
            inner_classes = inner.get('class', [])
            inner_class_str = ' '.join(inner_classes)
            if 'notion-callout-block' in inner_class_str:
                continue
            result = parse_notion_block(inner, depth=0, inside_callout=True)
            if result and result.strip():
                lines.append(result.strip())

        if not lines:
            t = extract_leaf_text(block)
            if t:
                lines.append(t)

        if lines:
            combined = '\n'.join(lines)
            safe_md = combined.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
            icon_html = f'<span class="callout-icon">{callout_icon}</span>' if callout_icon else ''
            return f'\n<div class="callout callout-{callout_color}">{icon_html}<div class="callout-md">{safe_md}</div></div>\n'
        return ''

    # DIVIDER
    if 'notion-divider-block' in class_str:
        return '\n---\n'

    # TABLE BLOCK
    if 'notion-table-block' in class_str and 'notion-selectable' in class_str:
        table = block.select_one('table')
        if not table:
            return ''

        rows = table.select('tr')
        if not rows:
            return ''

        md_rows = []
        for i, row in enumerate(rows):
            cells = row.select('th, td')
            cell_texts = []
            for cell in cells:
                cell_text = extract_leaf_text(cell).replace('|', '\\|').replace('\n', ' ')
                cell_texts.append(cell_text)

            md_rows.append('| ' + ' | '.join(cell_texts) + ' |')

            if i == 0:
                sep = '| ' + ' | '.join(['---'] * len(cell_texts)) + ' |'
                md_rows.append(sep)

        if md_rows:
            return '\n' + '\n'.join(md_rows) + '\n'
        return ''

    # QUOTE BLOCK
    if 'notion-quote-block' in class_str:
        text = extract_leaf_text(block)
        if text:
            quoted = '\n'.join(f'> {line}' for line in text.split('\n'))
            return f'\n{quoted}\n'
        return ''

    return ''


def protect_whitespace(html: str) -> str:
    """
    Захищає пробіли та таби всередині <span> елементів Notion
    від нормалізації BeautifulSoup.
    Замінює звичайні пробіли на \u00a0 (non-breaking space) в span-ах
    з data-token-index (код, текст Notion).
    """
    def replace_span_ws(m):
        open_tag = m.group(1)
        content = m.group(2)
        close_tag = m.group(3)
        # Замінюємо пробіли на NBSP, таби на 4 NBSP
        protected = content.replace('\t', '\u00a0\u00a0\u00a0\u00a0')
        protected = protected.replace(' ', '\u00a0')
        return f'{open_tag}{protected}{close_tag}'

    # Захищаємо whitespace у всіх span елементах з data-token-index
    result = re.sub(
        r'(<span[^>]*data-token-index[^>]*>)(.*?)(</span>)',
        replace_span_ws,
        html,
        flags=re.DOTALL
    )
    return result


def html_to_clean_markdown(html_content: str, url_map: dict) -> str:
    """Конвертує HTML-контент Notion у чистий Markdown."""
    # Захищаємо whitespace перед BS4 парсингом
    protected_html = protect_whitespace(html_content)
    soup = BeautifulSoup(protected_html, "html.parser")

    content = soup.select_one(".notion-page-content")
    if not content:
        content = soup.select_one("body")
    if not content:
        return ""

    md_parts = []

    def process_children(parent, depth=0):
        for child in parent.children:
            if not isinstance(child, Tag):
                continue

            classes = child.get('class', [])
            class_str = ' '.join(classes) if classes else ''

            if 'notion-selectable' in class_str:
                result = parse_notion_block(child, depth)
                if result:
                    md_parts.append(result)
            else:
                process_children(child, depth)

    process_children(content)

    raw_md = ''.join(md_parts)
    raw_md = re.sub(r'\n{3,}', '\n\n', raw_md)
    result = raw_md.strip()
    result = replace_notion_links_in_md(result, url_map)

    return result


def build_content_tree(node: dict, url_map: dict, temp_dir: str) -> dict:
    """
    Рекурсивно будує дерево контенту:
    - Для кожного вузла читає HTML з temp/
    - Конвертує в Markdown
    - Додає children рекурсивно
    """
    title = node["title"]
    url = node["url"]
    filename = safe_filename(title)
    filepath = os.path.join(temp_dir, filename)

    content_md = ""
    if os.path.exists(filepath):
        with open(filepath, "r", encoding="utf-8") as f:
            html = f.read()
        content_md = html_to_clean_markdown(html, url_map)
        print(f"  [OK] {title} ({len(content_md)} chars)")
    else:
        print(f"  [WARN] File not found: {filepath}")

    # Визначаємо номер модуля з title
    module_num = None
    if LANGUAGE == 'UA':
        m = re.match(r'Модуль\s+(\d+)\.', title)
    else:
        m = re.match(r'Module\s+(\d+)\.', title)
    if m:
        module_num = int(m.group(1))

    result = {
        "title": title,
        "url": url,
        "module": module_num,
        "content": content_md,
        "children": []
    }

    for child in node.get("children", []):
        child_node = build_content_tree(child, url_map, temp_dir)
        result["children"].append(child_node)

    return result


def main():
    print("=== Building Content JSON ===\n")

    temp_path = os.path.join(PROJECT_ROOT, TEMP_DIR)
    links_path = os.path.join(temp_path, LINKS_FILENAME)
    output_path = os.path.join(PROJECT_ROOT, CONTENT_FILENAME)

    if not os.path.exists(links_path):
        print(f"[ERROR] File not found: {links_path}")
        print("        Run crawl_links.py first!")
        sys.exit(1)

    if not os.path.exists(temp_path):
        print(f"[ERROR] Folder not found: {temp_path}")
        print("        Run download_pages.py first!")
        sys.exit(1)

    with open(links_path, "r", encoding="utf-8") as f:
        tree = json.load(f)

    url_map = build_url_to_title_map(tree)
    print(f"Total pages: {len(url_map)}")
    print(f"HTML source: {temp_path}\n")

    print("Converting HTML -> Markdown...\n")
    content_tree = build_content_tree(tree, url_map, temp_path)

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(content_tree, f, ensure_ascii=False, indent=2)

    file_size = os.path.getsize(output_path)
    print(f"\n[OK] Saved: {output_path}")
    print(f"     Filename: {CONTENT_FILENAME}")
    print(f"     Size: {file_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
