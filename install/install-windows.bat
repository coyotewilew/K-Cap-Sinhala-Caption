@echo off
REM Installs the Sinhala Captions panel for Premiere Pro (unsigned, for your own use).
setlocal
set "SRC=%~dp0.."
set "DEST=%APPDATA%\Adobe\CEP\extensions\com.sinhalacaptions.premiere"
echo K-Cap installer - made by @kalanasw
echo Allowing unsigned panels (PlayerDebugMode) ...
for %%V in (9 10 11 12 13) do reg add "HKCU\Software\Adobe\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
echo Copying panel to %DEST% ...
if exist "%DEST%" rmdir /s /q "%DEST%"
robocopy "%SRC%" "%DEST%" /E /XD install tests .git node_modules /NFL /NDL /NJH /NJS >nul
echo.
echo Done. Restart Premiere Pro, then open Window ^> Extensions ^> K-Cap.
pause
