@echo off
setlocal
cd /d "%~dp0" || exit /b 1
title Stalzone Discord Bot
chcp 65001 >nul
echo Stalzone - Запуск бота...
node --env-file-if-exists=.env index.js
if errorlevel 1 (
    echo Проверьте .env, подключение к Discord и установку Node.js.
    pause
    exit /b 1
)
