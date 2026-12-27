function Mask-Serial($serial) {
    if ($serial.Length -le 4) { return "****" }
    return "****" + $serial.Substring($serial.Length - 4)
}

Push-Location $PSScriptRoot\..

try {
    $propsPath = ".\android\local.properties"
    if (-not (Test-Path $propsPath)) {
        throw "android/local.properties not found. Run: Copy-Item android\local.properties.example android\local.properties; then edit and set sdk.dir="
    }

    $sdkDir = $null
    Get-Content $propsPath | ForEach-Object {
        if ($_ -match '^sdk\.dir\s*=\s*(.+)$') {
            $sdkDir = $matches[1].Trim()
        }
    }

    if (-not $sdkDir) {
        throw "sdk.dir not set in android/local.properties"
    }

    $adbExe = Join-Path $sdkDir "platform-tools\adb.exe"
    if (-not (Test-Path $adbExe)) {
        throw "adb.exe not found at $adbExe. Please install Android SDK Platform-Tools via Android Studio SDK Manager."
    }

    $apkPath = ".\android\app\build\outputs\apk\debug\app-debug.apk"
    if (-not (Test-Path $apkPath)) {
        throw "APK not found at $apkPath. Run: npm run android:build"
    }

    Write-Host "[ADB] Checking connected devices..."
    $allLines = & $adbExe devices 2>&1 | Where-Object { $_ -match '\S' }
    $allLines | ForEach-Object {
        $line = $_
        foreach ($m in [regex]::Matches($line, '(\S+)\t(device|offline|unauthorized)$')) {
            if ($m.Success) {
                $serial = $m.Groups[1].Value
                $state = $m.Groups[2].Value
                $masked = Mask-Serial $serial
                $line = $line.Replace($serial, $masked)
            }
        }
        Write-Host $line
    }

    $deviceLines = $allLines | Where-Object { $_ -match '\tdevice$' }
    $offlineLines = $allLines | Where-Object { $_ -match '\toffline$' }
    $unauthorizedLines = $allLines | Where-Object { $_ -match '\tunauthorized$' }

    if ($offlineLines.Count -gt 0) {
        throw "Device is offline. Reconnect the USB cable and retry."
    }

    if ($unauthorizedLines.Count -gt 0) {
        throw "Device found but not authorized. Unlock your phone, look for the 'Allow USB debugging' dialog, and tap Allow. Then re-run: npm run android:install"
    }

    if ($deviceLines.Count -eq 0) {
        Write-Host "[INFO] No ADB device detected."
        Write-Host "[INFO] Windows may see the phone but ADB may not (common with Huawei HDC mode)."
        Write-Host "[INFO] You can install the APK manually instead:"
        Write-Host "[INFO]   1. Run: npm run android:open-apk"
        Write-Host "[INFO]   2. Copy app-debug.apk to your phone"
        Write-Host "[INFO]   3. Open the file on your phone to install"
        throw "No ADB device available. Use manual install route instead."
    }

    if ($deviceLines.Count -gt 1) {
        throw "Multiple devices connected. Disconnect all but one phone and retry."
    }

    Write-Host "[ADB] Installing APK..."
    $installLines = & $adbExe install -r $apkPath 2>&1 | ForEach-Object { $_ }
    $installLines | ForEach-Object { Write-Host $_ }
    $installText = $installLines -join " "

    if ($installText -match "Success") {
        Write-Host "[INSTALL] APK installed successfully."
    } else {
        throw "Installation may have failed. Check output above."
    }
} catch {
    Write-Host "[ERROR] $_"
    exit 1
} finally {
    Pop-Location
}
