$JdkHome = $env:JAVA_HOME
if (-not $JdkHome -or -not (Test-Path (Join-Path $JdkHome "bin\java.exe"))) {
    $JdkHome = "C:\Program Files\Android\Android Studio\jbr"
}
$JavaExe = Join-Path $JdkHome "bin\java.exe"

if (-not (Test-Path $JavaExe)) {
    Write-Host "[ERROR] JDK 21 not found at $JavaExe (set JAVA_HOME or install Android Studio)"
    exit 1
}

Write-Host "[JDK] Using JDK at $JdkHome"

$env:JAVA_HOME = $JdkHome
$env:PATH = "$JdkHome\bin;$env:PATH"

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
        $unsignedApk = ".\android\app\build\outputs\apk\release\app-release-unsigned.apk"
        if (Test-Path $unsignedApk) {
            $apkPath = $unsignedApk
            Write-Host "[NOTE] android/keystore.properties not found; produced unsigned release APK."
        } else {
            throw "APK not found at expected path: $apkPath"
        }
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
