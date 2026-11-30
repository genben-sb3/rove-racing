@echo off
rem Rove Racing - einmalige Einrichtung (Doppelklick)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-RoveRacing.ps1" setup
pause
