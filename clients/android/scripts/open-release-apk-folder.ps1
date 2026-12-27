Push-Location $PSScriptRoot\..

try {
    $apkPath = ".\android\app\build\outputs\apk\release\app-release.apk"

    if (-not (Test-Path $apkPath)) {
        throw "APK not found at $apkPath. Run: npm run android:release"
    }

    $apk = Get-Item $apkPath
    $folder = $apk.DirectoryName

    Write-Host "[APK] File: $($apk.Name)"
    Write-Host "[APK] Size: $($apk.Length) bytes"
    Write-Host "[APK] Path: $($apk.FullName)"
    Write-Host "[APK] Opening folder: $folder"
    Write-Host ""
    Write-Host "To install:"
    Write-Host "  1. Copy app-release.apk to your phone (e.g. Download folder)"
    Write-Host "  2. Uninstall the old debug APK first (release cannot overwrite debug)"
    Write-Host "  3. Open the file on your phone"
    Write-Host "  4. If prompted, allow installation from unknown sources"

    explorer.exe $folder
} catch {
    Write-Host "[ERROR] $_"
    exit 1
} finally {
    Pop-Location
}
