@echo off
rem ASCII only on purpose: cmd misreads Arabic letters inside .bat files. The Arabic messages come from the node script.
chcp 65001 >nul
title Preview - Awwal Alkhatwat site
where node >nul 2>nul
if errorlevel 1 (
  echo node is not installed on this computer. Ask Claude to help.
  pause
  exit /b 1
)
set "APP="
for /d %%A in ("%~dp0..\*") do for /d %%B in ("%%A\*") do if exist "%%B\tools\preview_site.mjs" set "APP=%%B"
if not defined APP (
  echo Could not find tools\preview_site.mjs next to the site folder.
  pause
  exit /b 1
)
node "%APP%\tools\preview_site.mjs" %*
echo.
pause
