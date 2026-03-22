@echo off
echo ===============================================
echo   Notion Course Bot - Installer and Launcher
echo   Version 1.0.0
echo ===============================================
echo.

:: Check Python
python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python not found! Install Python 3.10+ from https://python.org
    pause
    exit /b 1
)

echo [1/5] Installing pip packages...
echo.
pip install playwright beautifulsoup4 requests
if errorlevel 1 (
    echo [ERROR] Failed to install pip packages!
    pause
    exit /b 1
)

echo.
echo [2/5] Installing Playwright browser...
echo.
python -m playwright install chromium
if errorlevel 1 (
    echo [ERROR] Failed to install Playwright browser!
    pause
    exit /b 1
)

echo.
echo ===============================================
echo   Running Pipeline
echo ===============================================
echo.

echo [3/5] Step 1: Crawling links...
echo.
python get_data\crawl_links.py
if errorlevel 1 (
    echo.
    echo [ERROR] Step 1 failed!
    pause
    exit /b 1
)

echo.
echo [4/5] Step 2: Downloading HTML pages...
echo.
python get_data\download_pages.py
if errorlevel 1 (
    echo.
    echo [ERROR] Step 2 failed!
    pause
    exit /b 1
)

echo.
echo [5/5] Step 3: Building content JSON...
echo.
python get_data\build_content.py
if errorlevel 1 (
    echo.
    echo [ERROR] Step 3 failed!
    pause
    exit /b 1
)

echo.
echo ===============================================
echo   [OK] Done! All steps completed successfully.
echo ===============================================
echo.
echo Press any key to exit...
pause >nul
