$AndroidStudioJbr = "C:\Program Files\Android\Android Studio\jbr"
$JavaExe = Join-Path $AndroidStudioJbr "bin\java.exe"

if (-not (Test-Path $JavaExe)) {
    Write-Host "[ERROR] Android Studio JDK not found at $JavaExe"
    Write-Host "[ERROR] Please install Android Studio or ensure JDK 21 is present."
    exit 1
}

Write-Host "[JDK] Using Android Studio JBR at $AndroidStudioJbr"

$env:JAVA_HOME = $AndroidStudioJbr
$env:PATH = "$AndroidStudioJbr\bin;$env:PATH"

cmd /c "`"$JavaExe`" -version 2>&1"
Write-Host ""

Push-Location $PSScriptRoot\..

try {
    Write-Host "[CAP] Running cap:sync..."
    & npm run cap:sync
    if ($LASTEXITCODE -ne 0) {
        throw "cap:sync failed with exit code $LASTEXITCODE"
    }

    Write-Host "[GRADLE] Building release APK..."
    & .\android\gradlew.bat -p android assembleRelease
    if ($LASTEXITCODE -ne 0) {
        throw "assembleRelease failed with exit code $LASTEXITCODE"
    }

    $apkPath = ".\android\app\build\outputs\apk\release\app-release.apk"
    if (-not (Test-Path $apkPath)) {
        throw "APK not found at expected path: $apkPath"
    }

    $apk = Get-Item $apkPath
    Write-Host "[APK] BUILD SUCCESS"
    Write-Host "[APK] Path: $($apk.FullName)"
    Write-Host "[APK] Size: $($apk.Length) bytes"
    Write-Host "[APK] Modified: $($apk.LastWriteTime)"
} catch {
    Write-Host "[ERROR] $_"
    exit 1
} finally {
    Pop-Location
}
