const app = {
    data: null,
    pages: [],
    pageIndex: 0,
    courseSettings: null,
    selectedCourse: '',
    showRecommended: false,

    normalizeSpaces(text) {
        if (!text) return text;
        return text
            .replace(/&nbsp;/g, ' ')
            .replace(/\u00a0/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&nbsp;/g, ' ')
            .replace(/\*\*[ \t]+/g, '**')
            .replace(/\*\*([^*]+?):\*\*(?=\S)/g, '**$1:** ')
            .replace(/\*\*([^*]+?)\.\*\*(?=\S)/g, '**$1.** ')
            .replace(/\*\*([^*]+?)—\*\*/g, '**$1** —')
            .replace(/\*\*([^*\n]+?)\*\*(?=[а-яіїєґa-z])/gi, '**$1** ')
            .replace(/([\u{1F300}-\u{1FAFF}])\*\*/gu, '$1 **')
            .replace(/^-\*\*/gm, '- **')
            .replace(/^(\d+\.)\*\*/gm, '$1 **');
    },

    stripMarkdown(md) {
        if (!md) return '';
        return md
            .replace(/&nbsp;/g, ' ')
            .replace(/\u00a0/g, ' ')
            .replace(/```[\s\S]*?```/g, ' ')
            .replace(/`[^`]+`/g, ' ')
            .replace(/!?\[[^\]]*\]\([^)]*\)/g, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/#{1,6}\s/g, ' ')
            .replace(/[*_~]{1,3}/g, '')
            .replace(/\|/g, ' ')
            .replace(/-{3,}/g, ' ')
            .replace(/^[>\-*+]\s/gm, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    },

    flattenTree(node, depth = 0, parent = null) {
        const _ = this;
        const cleanContent = _.normalizeSpaces(node.content);
        const page = {
            title: node.title,
            url: node.url,
            content: cleanContent,
            plainContent: _.stripMarkdown(cleanContent),
            depth,
            parent,
            children: []
        };
        const result = [page];
        if (node.children) {
            node.children.forEach(c => {
                const childPages = _.flattenTree(c, depth + 1, page);
                page.children.push(childPages[0]);
                result.push(...childPages);
            });
        }
        return result;
    },

    getPageIcon(title) {
        if (title.startsWith('Рівень')) return '📚';
        if (title.startsWith('Модуль')) return '📖';
        if (title.startsWith('Додаток')) return '📎';
        if (title.startsWith('Бонус')) return '🎁';
        if (title.includes('Лог')) return '📋';
        if (title.includes('Треки')) return '🛤️';
        if (title.includes('Економіка')) return '💰';
        if (title.includes('vs')) return '⚖️';
        return '📄';
    },

    updateProgress() {
        const _ = this;
        const filtered = _.getFilteredPageIndices();
        const total = filtered.length;
        const pos = filtered.indexOf(_.pageIndex);
        const current = pos >= 0 ? pos + 1 : 1;
        const pct = total ? Math.round((current / total) * 100) : 0;
        document.getElementById('progressFill').style.width = pct + '%';
        document.getElementById('progressText').textContent = `${current} / ${total}`;
        const mFill = document.getElementById('progressFillMobile');
        const mText = document.getElementById('progressTextMobile');
        if (mFill) mFill.style.width = pct + '%';
        if (mText) mText.textContent = `${current} / ${total}`;
    },

    generateSlug(title) {
        return title
            .toLowerCase()
            .replace(/[^\wа-яіїєґ\s-]/gi, '')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
            .substring(0, 80);
    },

    escapeRegex(str) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    },

    getFilteredPageIndices() {
        const _ = this;
        if (!_.courseSettings || !_.courseSettings.courses) return _.pages.map((p, i) => i);
        const course = _.courseSettings.courses.find(c => c.name === _.selectedCourse);
        const alwaysShow = _.courseSettings.alwaysShow || [];
        if (!course || (!course.required.length && !course.useful.length)) return _.pages.map((p, i) => i);

        let allowedModules = [...course.required];
        if (_.showRecommended) allowedModules = allowedModules.concat(course.useful);

        const indices = [];
        const addPage = (node, idx) => {
            indices.push(idx);
        };

        if (_.data.children) {
            _.data.children.forEach(section => {
                const sIdx = _.pages.findIndex(p => p.url === section.url);
                const alwaysEntry = alwaysShow.find(a => section.title.includes(a.title));

                if (alwaysEntry) {
                    addPage(section, sIdx);
                    if (alwaysEntry.children_show && section.children) {
                        section.children.forEach(child => {
                            const cIdx = _.pages.findIndex(p => p.url === child.url);
                            addPage(child, cIdx);
                        });
                    }
                    return;
                }

                const isModuleAllowed = section.module != null && allowedModules.includes(section.module);
                const hasAllowedChild = section.module == null && (section.children || []).some(
                    child => child.module != null && allowedModules.includes(child.module)
                );

                if (!isModuleAllowed && !hasAllowedChild) return;

                addPage(section, sIdx);
                if (section.children) {
                    section.children.forEach(child => {
                        const childAlways = alwaysShow.find(a => child.title.includes(a.title));
                        if (childAlways) {
                            const cIdx = _.pages.findIndex(p => p.url === child.url);
                            addPage(child, cIdx);
                            return;
                        }
                        if (child.module == null) return;
                        if (allowedModules.includes(child.module)) {
                            const cIdx = _.pages.findIndex(p => p.url === child.url);
                            addPage(child, cIdx);
                        }
                    });
                }
            });
        }
        return indices;
    },

    buildSidebar() {
        const _ = this;
        const sidebar = document.getElementById('sidebar');
        sidebar.innerHTML = '';

        let allowedModules = null;
        let alwaysShow = [];
        if (_.courseSettings && _.courseSettings.courses) {
            const course = _.courseSettings.courses.find(c => c.name === _.selectedCourse);
            alwaysShow = _.courseSettings.alwaysShow || [];
            if (course && (course.required.length || course.useful.length)) {
                allowedModules = [...course.required];
                if (_.showRecommended) {
                    allowedModules = allowedModules.concat(course.useful);
                }
            }
        }

        const rootEl = _.createNavItem(_.pages[0], 0, false);
        const rootAlways = alwaysShow.some(a => _.pages[0].title.includes(a.title));
        if (!allowedModules || rootAlways) {
            sidebar.appendChild(rootEl);
        }

        if (_.data.children) {
            _.data.children.forEach(section => {
                const sectionIdx = _.pages.findIndex(p => p.url === section.url);

                let forceNoChildren = false;
                let forceAllChildren = false;
                if (allowedModules !== null) {
                    const alwaysEntry = alwaysShow.find(a => section.title.includes(a.title));
                    if (alwaysEntry) {
                        if (alwaysEntry.children_show) {
                            forceAllChildren = true;
                        } else {
                            forceNoChildren = true;
                        }
                    } else {
                        if (section.module == null) {
                            const hasAllowedChild = (section.children || []).some(
                                child => child.module != null && allowedModules.includes(child.module)
                            );
                            if (!hasAllowedChild) return;
                        } else {
                            if (!allowedModules.includes(section.module)) return;
                        }
                    }
                }

                const sectionEl = document.createElement('div');
                sectionEl.className = 'nav-section';
                if (section.module != null) {
                    sectionEl.dataset.module = section.module;
                }

                let filteredChildren = forceNoChildren ? [] : (section.children || []);
                if (allowedModules !== null && !forceNoChildren && !forceAllChildren) {
                    filteredChildren = filteredChildren.filter(child => {
                        const childEntry = alwaysShow.find(a => child.title.includes(a.title));
                        if (childEntry) return true;
                        if (child.module == null) return false;
                        return allowedModules.includes(child.module);
                    });
                }

                const titleEl = document.createElement('div');
                titleEl.className = 'nav-section-title';
                titleEl.dataset.index = sectionIdx;
                titleEl.innerHTML = `
                    <span class="icon">${_.getPageIcon(section.title)}</span>
                    <span>${section.title}</span>
                    ${filteredChildren.length ? `<span class="badge">${filteredChildren.length}</span>` : ''}
                    ${filteredChildren.length ? '<span class="chevron">▶</span>' : ''}
                `;

                let childrenEl = null;
                if (filteredChildren.length) {
                    childrenEl = document.createElement('div');
                    childrenEl.className = 'nav-children';
                    childrenEl.id = 'nav-children-' + sectionIdx;

                    filteredChildren.forEach(child => {
                        const childIdx = _.pages.findIndex(p => p.url === child.url);
                        const itemEl = _.createNavItem(_.pages[childIdx], childIdx, true);
                        childrenEl.appendChild(itemEl);
                    });

                    titleEl._childrenEl = childrenEl;
                }

                titleEl.addEventListener('click', () => {
                    const isActive = titleEl.classList.contains('active');
                    if (childrenEl) {
                        if (isActive) {
                            titleEl.classList.toggle('expanded');
                            childrenEl.classList.toggle('open');
                            return;
                        }
                        titleEl.classList.add('expanded');
                        childrenEl.classList.add('open');
                    }
                    _.navigateTo(sectionIdx);
                });

                sectionEl.appendChild(titleEl);
                if (childrenEl) sectionEl.appendChild(childrenEl);
                sidebar.appendChild(sectionEl);
            });
        }
    },

    createNavItem(page, index, isChild) {
        const _ = this;
        const el = document.createElement('div');
        el.className = isChild ? 'nav-item' : 'nav-section-title';
        el.dataset.index = index;
        if (isChild) {
            el.innerHTML = `<span class="icon">${_.getPageIcon(page.title)}</span><span>${page.title}</span>`;
        } else {
            el.innerHTML = `<span class="icon">🏠</span><span>${page.title}</span>`;
        }
        el.addEventListener('click', () => _.navigateTo(index));
        return el;
    },

    updateNavActive() {
        const _ = this;
        document.querySelectorAll('.nav-item, .nav-section-title').forEach(el => {
            el.classList.remove('active');
        });
        const active = document.querySelector(`[data-index="${_.pageIndex}"]`);
        if (active) {
            active.classList.add('active');
            const parent = active.closest('.nav-section');
            if (parent) {
                const title = parent.querySelector('.nav-section-title');
                const children = parent.querySelector('.nav-children');
                if (title && children) {
                    title.classList.add('expanded');
                    children.classList.add('open');
                }
            }
        }
    },

    navigateTo(index) {
        const _ = this;
        if (index < 0 || index >= _.pages.length) return;
        _.pageIndex = index;

        const newHash = `#${index}`;
        if (location.hash !== newHash) {
            history.pushState(null, '', newHash);
        }

        _.updateProgress();
        _.renderPage(_.pages[index]);
        _.buildToc();
        _.updateNavActive();
        document.getElementById('mainContent').scrollTo({ top: 0, behavior: 'smooth' });

        document.getElementById('sidebar').classList.remove('open');
        document.getElementById('sidebarOverlay').classList.remove('open');
        _.savePrefs();
    },

    renderPage(page) {
        const _ = this;
        const main = document.getElementById('mainContent');
        const wrapper = document.createElement('div');
        wrapper.className = 'content-wrapper';

        let breadcrumbHtml = '';
        if (page.parent) {
            breadcrumbHtml = `<div class="breadcrumbs">
                <span onclick="app.navigateTo(0)">🏠 Курс</span>
                <span class="sep">›</span>
                ${page.parent ? `<span onclick="app.navigateTo(${_.pages.indexOf(page.parent)})">${page.parent.title}</span><span class="sep">›</span>` : ''}
                <span>${page.title}</span>
            </div>`;
        }

        let contentHtml = page.content ? marked.parse(page.content) : '<p style="color:var(--text-muted)">Ця сторінка є розділом навігації.</p>';
        contentHtml = contentHtml.replace(/\*\*[ \t]*(.*?)[ \t]*\*\*/g, '<strong>$1</strong>');

        let childCardsHtml = '';
        if (page.children && page.children.length > 0) {
            const filtered = _.getFilteredPageIndices();
            const visibleChildren = page.children.filter(child => {
                const idx = _.pages.indexOf(child);
                return filtered.includes(idx);
            });
            if (visibleChildren.length > 0) {
                const cards = visibleChildren.map(child => {
                    const childIdx = _.pages.indexOf(child);
                    return `<div class="child-card" onclick="app.navigateTo(${childIdx})">
                        <span class="card-icon">${_.getPageIcon(child.title)}</span>
                        <span class="card-title">${child.title}</span>
                    </div>`;
                }).join('');
                childCardsHtml = `
                    <div class="child-pages">
                        <div class="child-pages-title">Підрозділи</div>
                        <div class="child-cards">${cards}</div>
                    </div>`;
            }
        }

        let navHtml = '';
        const filteredIndices = _.getFilteredPageIndices();
        const currentPos = filteredIndices.indexOf(_.pageIndex);
        const prevIdx = currentPos > 0 ? filteredIndices[currentPos - 1] : null;
        const nextIdx = currentPos < filteredIndices.length - 1 ? filteredIndices[currentPos + 1] : null;
        if (prevIdx !== null || nextIdx !== null) {
            navHtml = '<div class="page-nav">';
            if (prevIdx !== null) {
                navHtml += `<div class="page-nav-btn prev" onclick="app.navigateTo(${prevIdx})">
                    <div class="label">← Попередня</div>
                    <div class="title">${_.pages[prevIdx].title}</div>
                </div>`;
            }
            if (nextIdx !== null) {
                navHtml += `<div class="page-nav-btn next" onclick="app.navigateTo(${nextIdx})">
                    <div class="label">Наступна →</div>
                    <div class="title">${_.pages[nextIdx].title}</div>
                </div>`;
            }
            navHtml += '</div>';
        }

        const wordCount = page.content ? page.content.split(/\s+/).length : 0;
        const readingTime = Math.max(1, Math.ceil(wordCount / 200));

        wrapper.innerHTML = `
            ${breadcrumbHtml}
            <h1 class="page-title">${page.title}</h1>
            <div class="page-meta">
                <span class="tag">${_.getPageIcon(page.title)} ${page.depth === 0 ? 'Головна' : page.depth === 1 ? 'Розділ' : 'Модуль'}</span>
                <span>~${readingTime} хв читання</span>
                ${page.children.length ? `<span>${page.children.length} підрозділів</span>` : ''}
            </div>
            <div class="md-content">${contentHtml}</div>
            ${childCardsHtml}
            ${navHtml}
        `;

        main.innerHTML = '';
        main.appendChild(wrapper);

        wrapper.querySelectorAll('.callout-md').forEach(el => {
            const md = el.textContent;
            el.innerHTML = marked.parse(md);
        });

        wrapper.querySelectorAll('.md-content table').forEach(table => {
            const wrap = document.createElement('div');
            wrap.className = 'table-wrap';
            table.parentNode.insertBefore(wrap, table);
            wrap.appendChild(table);
        });

        wrapper.querySelectorAll('pre').forEach(pre => {
            const code = pre.querySelector('code');
            if (!code) return;

            const text = code.textContent.trim();
            if (!code.querySelector('.token')) {
                try {
                    const parsed = JSON.parse(text);
                    code.textContent = JSON.stringify(parsed, null, 4);
                    code.classList.add('language-json');
                } catch(e) {}
                hljs.highlightElement(code);
            }

            const copyIcon = '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
            const checkIcon = '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"></polyline></svg>';
            const btn = document.createElement('button');
            btn.className = 'copy-btn';
            btn.innerHTML = copyIcon;
            btn.title = 'Копіювати';
            btn.onclick = () => {
                navigator.clipboard.writeText(code.textContent).then(() => {
                    btn.innerHTML = checkIcon;
                    btn.classList.add('copied');
                    setTimeout(() => {
                        btn.innerHTML = copyIcon;
                        btn.classList.remove('copied');
                    }, 2000);
                });
            };
            pre.appendChild(btn);
        });
    },

    buildToc() {
        const _ = this;
        const tocList = document.getElementById('tocList');
        const toc = document.getElementById('toc');
        const headings = document.querySelectorAll('.md-content h2, .md-content h3, .md-content h4');

        tocList.innerHTML = '';

        if (headings.length === 0) {
            return;
        }

        headings.forEach((h, i) => {
            const id = 'heading-' + i;
            h.id = id;

            const item = document.createElement('div');
            item.className = 'toc-item';
            item.dataset.level = h.tagName.charAt(1);
            item.textContent = h.textContent;
            item.addEventListener('click', () => {
                h.scrollIntoView({ behavior: 'smooth', block: 'start' });
                document.getElementById('toc').classList.remove('open');
                document.getElementById('sidebarOverlay').classList.remove('open');
            });
            tocList.appendChild(item);
        });

        _.setupScrollSpy();
    },

    setupScrollSpy() {
        const _ = this;
        const main = document.getElementById('mainContent');
        const tocItems = document.querySelectorAll('.toc-item');
        const headings = document.querySelectorAll('.md-content h2, .md-content h3, .md-content h4');

        if (!headings.length) return;

        const onScroll = () => {
            let activeIdx = 0;
            headings.forEach((h, i) => {
                const rect = h.getBoundingClientRect();
                if (rect.top <= 120) activeIdx = i;
            });
            tocItems.forEach((item, i) => {
                item.classList.toggle('active', i === activeIdx);
            });
        };

        main.addEventListener('scroll', onScroll);
        onScroll();
    },

    setupSearch() {
        const _ = this;

        const bindSearch = (input, results, onSelect) => {
            input.addEventListener('input', () => {
                const q = input.value.trim().toLowerCase();
                if (q.length < 2) { results.classList.remove('open'); return; }

                const matches = _.pages
                    .map((p, i) => ({ page: p, index: i }))
                    .filter(({ page }) => {
                        return page.title.toLowerCase().includes(q) ||
                               (page.plainContent && page.plainContent.toLowerCase().includes(q));
                    })
                    .slice(0, 10);

                if (!matches.length) { results.classList.remove('open'); return; }

                const qRegex = new RegExp(_.escapeRegex(q), 'gi');

                results.innerHTML = matches.map(({ page, index }) => {
                    let snippet = '';
                    const plain = page.plainContent || '';
                    const pos = plain.toLowerCase().indexOf(q);
                    if (pos > -1) {
                        const start = Math.max(0, pos - 50);
                        const end = Math.min(plain.length, pos + q.length + 80);
                        let s = plain.substring(start, end);
                        s = s.replace(/</g, '&lt;').replace(qRegex, m => `<mark>${m}</mark>`);
                        snippet = (start > 0 ? '...' : '') + s + (end < plain.length ? '...' : '');
                    }
                    const highlightedTitle = page.title.replace(qRegex, m => `<mark>${m}</mark>`);
                    return `<div class="search-result-item" data-index="${index}">
                        <div class="res-title">${_.getPageIcon(page.title)} ${highlightedTitle}</div>
                        ${snippet ? `<div class="res-snippet">${snippet}</div>` : ''}
                    </div>`;
                }).join('');
                results.classList.add('open');
            });

            results.addEventListener('click', e => {
                const item = e.target.closest('.search-result-item');
                if (item) {
                    _.navigateTo(parseInt(item.dataset.index));
                    input.value = '';
                    results.classList.remove('open');
                    if (onSelect) onSelect();
                }
            });
        };

        bindSearch(
            document.getElementById('searchInput'),
            document.getElementById('searchResults')
        );

        bindSearch(
            document.getElementById('searchInputMobile'),
            document.getElementById('searchResultsMobile'),
            () => document.getElementById('searchOverlay').classList.remove('open')
        );

        document.addEventListener('click', e => {
            if (!e.target.closest('.header-search')) {
                document.getElementById('searchResults').classList.remove('open');
            }
        });
    },

    setupScrollTop() {
        const btn = document.getElementById('scrollTopBtn');
        const main = document.getElementById('mainContent');
        main.addEventListener('scroll', () => {
            btn.classList.toggle('visible', main.scrollTop > 300);
        });
        btn.addEventListener('click', () => {
            main.scrollTo({ top: 0, behavior: 'smooth' });
        });
    },

    setupMobile() {
        const burger = document.getElementById('burgerBtn');
        const sidebar = document.getElementById('sidebar');
        const overlay = document.getElementById('sidebarOverlay');
        const searchBtn = document.getElementById('searchBtn');
        const searchOvl = document.getElementById('searchOverlay');
        const settingsBtn = document.getElementById('settingsBtn');
        const settingsOvl = document.getElementById('settingsOverlay');
        const tocBtn = document.getElementById('tocBtn');
        const toc = document.getElementById('toc');

        const closeAll = () => {
            sidebar.classList.remove('open');
            overlay.classList.remove('open');
            searchOvl.classList.remove('open');
            settingsOvl.classList.remove('open');
            toc.classList.remove('open');
        };

        burger.addEventListener('click', () => {
            const wasOpen = sidebar.classList.contains('open');
            closeAll();
            if (!wasOpen) {
                sidebar.classList.add('open');
                overlay.classList.add('open');
            }
        });
        overlay.addEventListener('click', closeAll);

        searchBtn.addEventListener('click', () => {
            const wasOpen = searchOvl.classList.contains('open');
            closeAll();
            if (!wasOpen) {
                searchOvl.classList.add('open');
                document.getElementById('searchInputMobile').focus();
            }
        });
        searchOvl.addEventListener('click', e => {
            if (e.target === searchOvl) closeAll();
        });

        settingsBtn.addEventListener('click', () => {
            const wasOpen = settingsOvl.classList.contains('open');
            closeAll();
            if (!wasOpen) settingsOvl.classList.add('open');
        });
        settingsOvl.addEventListener('click', e => {
            if (e.target === settingsOvl) closeAll();
        });

        tocBtn.addEventListener('click', () => {
            const wasOpen = toc.classList.contains('open');
            closeAll();
            if (!wasOpen) {
                toc.classList.add('open');
                overlay.classList.add('open');
            }
        });

        const settingsBtnDesktop = document.getElementById('settingsBtnDesktop');
        if (settingsBtnDesktop) {
            settingsBtnDesktop.addEventListener('click', () => {
                const wasOpen = settingsOvl.classList.contains('open');
                closeAll();
                if (!wasOpen) settingsOvl.classList.add('open');
            });
        }
    },

    setupKeyboard() {
        const _ = this;
        document.addEventListener('keydown', e => {
            if (document.activeElement.tagName === 'INPUT') return;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (_.pageIndex > 0) _.navigateTo(_.pageIndex - 1);
            }
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                if (_.pageIndex < _.pages.length - 1) _.navigateTo(_.pageIndex + 1);
            }
            if (e.key === '/' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                document.getElementById('searchInput').focus();
            }
        });
    },

    setupHistory() {
        const _ = this;
        const onHashChange = () => {
            const idx = _.parseHashIndex();
            if (idx !== _.pageIndex) {
                _.pageIndex = idx;
                _.updateProgress();
                _.renderPage(_.pages[idx]);
                _.buildToc();
                _.updateNavActive();
                document.getElementById('mainContent').scrollTo({ top: 0 });
            }
        };
        window.addEventListener('popstate', onHashChange);
        window.addEventListener('hashchange', onHashChange);
    },

    parseHashIndex() {
        const _ = this;
        const hash = location.hash;
        if (hash && hash.match(/^#\d/)) {
            const match = hash.match(/^#(\d+)/);
            if (match) {
                const idx = parseInt(match[1]);
                if (idx >= 0 && idx < _.pages.length) return idx;
            }
        }
        return 0;
    },

    parseFileInfo(filename) {
        const match = filename.match(/^content_(.+?)_([A-Z]{2})\.json$/);
        if (!match) return null;
        return { filename, version: match[1], lang: match[2] };
    },

    savePrefs() {
        const _ = this;
        localStorage.setItem('course_prefs', JSON.stringify({
            version: _.currentVersion,
            lang: _.currentLang,
            page: _.pageIndex,
            course: _.selectedCourse,
            recommended: _.showRecommended
        }));
    },

    loadPrefs() {
        try {
            return JSON.parse(localStorage.getItem('course_prefs')) || {};
        } catch { return {}; }
    },

    setupCourseFilter() {
        const _ = this;
        const courseSelect = document.getElementById('courseSelect');
        const recommendedToggle = document.getElementById('showRecommended');
        const courseRow = courseSelect.closest('.modal-row');
        const recommendedRow = recommendedToggle.closest('.modal-row');

        if (!_.courseSettings || !_.courseSettings.courses) {
            if (courseRow) courseRow.style.display = 'none';
            if (recommendedRow) recommendedRow.style.display = 'none';
            return;
        }

        if (courseRow) courseRow.style.display = '';
        if (recommendedRow) recommendedRow.style.display = '';

        const courses = _.courseSettings.courses;
        courseSelect.innerHTML = courses.map(c =>
            `<option value="${c.name}" ${c.name === _.selectedCourse ? 'selected' : ''}>${c.name}</option>`
        ).join('');

        recommendedToggle.checked = _.showRecommended;

        const onChange = () => {
            _.selectedCourse = courseSelect.value;
            _.showRecommended = recommendedToggle.checked;
            _.savePrefs();
            _.applyModuleFilter();
        };

        courseSelect.addEventListener('change', onChange);
        recommendedToggle.addEventListener('change', onChange);

        _.applyModuleFilter();
    },

    applyModuleFilter() {
        const _ = this;
        _.buildSidebar();
        _.updateNavActive();
        _.updateProgress();
        _.renderPage(_.pages[_.pageIndex]);
    },

    setupSelectors() {
        const _ = this;
        const versionSelectM = document.getElementById('versionSelectMobile');
        const langSelectM = document.getElementById('langSelectMobile');

        const versions = [...new Set(_.manifest.map(f => f.version))];
        const vOpts = versions.map(v =>
            `<option value="${v}" ${v === _.currentVersion ? 'selected' : ''}>v${v}</option>`
        ).join('');
        versionSelectM.innerHTML = vOpts;

        const updateLangs = () => {
            const langs = _.manifest
                .filter(f => f.version === _.currentVersion)
                .map(f => f.lang);
            const lOpts = langs.map(l =>
                `<option value="${l}" ${l === _.currentLang ? 'selected' : ''}>${l}</option>`
            ).join('');
            langSelectM.innerHTML = lOpts;
            langSelectM.disabled = langs.length <= 1;
        };
        updateLangs();

        versionSelectM.addEventListener('change', () => {
            _.currentVersion = versionSelectM.value;
            const langs = _.manifest.filter(f => f.version === _.currentVersion).map(f => f.lang);
            _.currentLang = langs.includes(_.currentLang) ? _.currentLang : langs[0];
            updateLangs();
            _.savePrefs();
            _.loadCourse();
        });

        langSelectM.addEventListener('change', () => {
            _.currentLang = langSelectM.value;
            _.savePrefs();
            _.loadCourse();
        });
    },

    async loadCourse() {
        const _ = this;
        const filename = `content_${_.currentVersion}_${_.currentLang}.json`;

        try {
            const res = await fetch('data/' + filename);
            _.data = await res.json();
        } catch {
            return;
        }

        try {
            const courseFile = `course_${_.currentVersion}_${_.currentLang}.json`;
            const csRes = await fetch('data/' + courseFile);
            _.courseSettings = await csRes.json();
        } catch { _.courseSettings = null; }

        _.pages = _.flattenTree(_.data);
        _.buildSidebar();
        _.setupCourseFilter();
        _.updateProgress();

        const startPage = Math.min(_.pageIndex, _.pages.length - 1);
        _.navigateTo(startPage);
    },

    async init() {
        const _ = this;

        let manifestFiles = [];
        try {
            const mRes = await fetch('data/manifest.json');
            const manifest = await mRes.json();
            manifestFiles = manifest.files || [];
        } catch {
            manifestFiles = ['content_1.0.0_UA.json'];
        }

        _.manifest = manifestFiles.map(f => _.parseFileInfo(f)).filter(Boolean);

        if (!_.manifest.length) {
            document.getElementById('splash').innerHTML = `
                <div style="color:var(--red);font-size:16px">❌ Немає файлів курсу</div>
            `;
            return;
        }

        const prefs = _.loadPrefs();
        _.currentVersion = prefs.version && _.manifest.some(f => f.version === prefs.version)
            ? prefs.version : _.manifest[0].version;
        _.currentLang = prefs.lang && _.manifest.some(f => f.version === _.currentVersion && f.lang === prefs.lang)
            ? prefs.lang : _.manifest.find(f => f.version === _.currentVersion).lang;
        _.pageIndex = prefs.page || 0;
        _.selectedCourse = prefs.course || '';
        _.showRecommended = prefs.recommended || false;

        try {
            const courseFile = `course_${_.currentVersion}_${_.currentLang}.json`;
            const csRes = await fetch('data/' + courseFile);
            _.courseSettings = await csRes.json();
            if (!_.selectedCourse && _.courseSettings.courses.length) {
                _.selectedCourse = _.courseSettings.courses[0].name;
            }
        } catch { _.courseSettings = null; }

        const filename = `content_${_.currentVersion}_${_.currentLang}.json`;
        try {
            const res = await fetch('data/' + filename);
            _.data = await res.json();
        } catch (err) {
            document.getElementById('splash').innerHTML = `
                <div style="color:var(--red);font-size:16px">❌ Помилка завантаження</div>
                <div style="color:var(--text-muted);font-size:13px">Не вдалось завантажити data/${filename}</div>
                <div style="color:var(--text-muted);font-size:12px;margin-top:8px">
                    Переконайтесь, що файл відкритий через HTTP-сервер.<br>
                    Спробуйте: <code style="color:var(--orange)">python -m http.server 3000</code>
                </div>
            `;
            return;
        }

        marked.setOptions({
            breaks: true,
            gfm: true,
            headerIds: false,
            highlight(code, lang) {
                if (lang && hljs.getLanguage(lang)) {
                    try { return hljs.highlight(code, { language: lang }).value; } catch(e) {}
                }
                try { return hljs.highlightAuto(code).value; } catch(e) {}
                return code;
            }
        });

        _.pages = _.flattenTree(_.data);
        _.buildSidebar();
        _.updateProgress();
        _.setupSelectors();
        _.setupCourseFilter();
        _.setupSearch();
        _.setupScrollTop();
        _.setupMobile();
        _.setupKeyboard();
        _.setupHistory();

        const hashIdx = _.parseHashIndex();
        const startPage = hashIdx || Math.min(_.pageIndex, _.pages.length - 1);
        _.navigateTo(startPage);
    }
};

app.init();