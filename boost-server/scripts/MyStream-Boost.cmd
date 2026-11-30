@echo off
rem Copyright (C) 2026 MyStream contributors - GPL-2.0
rem Inicia o MyStream PC Boost com o Node que vem no pacote (nao precisa instalar nada).
title MyStream PC Boost
cd /d "%~dp0app"
"%~dp0node.exe" src\server.js
pause
