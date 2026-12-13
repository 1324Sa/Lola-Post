@echo off
title Lola Post
cd /d "%~dp0"
if not exist .env copy .env.example .env >nul
if not exist node_modules (
  echo Installing Lola Post for the first time...
  call npm install
)
start "" http://localhost:3000
node server.js
pause
