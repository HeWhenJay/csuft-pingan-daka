Push-Location $PSScriptRoot\..

try {
    $apkPath = ".\android\app\build\outputs\apk\debug\app-debug.apk"

    if (-not (Test-Path $apkPath)) {
        throw "APK not found at $apkPath. Run: npm run android:build"
    }

    $apk = Get-Item $apkPath
    $folder = $apk.DirectoryName

    Write-Host "[APK] File: $($apk.Name)"
    Write-Host "[APK] Size: $($apk.Length) bytes"
    Write-Host "[APK] Path: $($apk.FullName)"
    Write-Host "[APK] Opening folder: $folder"
    Write-Host ""
    Write-Host "To install:"
    Write-Host "  1. Copy app-debug.apk to your phone (e.g. Download folder)"
    Write-Host "  2. Open the file on your phone"
    Write-Host "  3. If prompted, allow installation from unknown sources"

    explorer.exe $folder
} catch {
    Write-Host "[ERROR] $_"
    exit 1
} finally {
    Pop-Location
}
