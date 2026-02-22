
# Script to safely start MongoDB
Write-Host "Attempting to start MongoDB..." -ForegroundColor Cyan

# 1. Try Service
try {
    Start-Service MongoDB -ErrorAction Stop
    Write-Host "[OK] MongoDB Service started" -ForegroundColor Green
    exit 0
} catch {
    Write-Host "[INFO] MongoDB Service not found or failed to start." -ForegroundColor Yellow
}

# 2. Try Executable Common Paths
$paths = @(
    "C:\Program Files\MongoDB\Server\*\bin\mongod.exe",
    "C:\Program Files (x86)\MongoDB\Server\*\bin\mongod.exe"
)

foreach ($pathPattern in $paths) {
    $found = Get-ChildItem -Path $pathPattern -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) {
        Write-Host "[INFO] Found mongod at: $($found.FullName)"
        Write-Host "[INFO] Starting mongod..."
        
        # Create db dir if not exists
        $dbPath = "C:\data\db"
        if (!(Test-Path $dbPath)) {
            New-Item -ItemType Directory -Force -Path $dbPath | Out-Null
        }

        Start-Process -FilePath $found.FullName -ArgumentList "--dbpath `"$dbPath`""
        Write-Host "[OK] MongoDB started manually." -ForegroundColor Green
        exit 0
    }
}

Write-Host "[ERROR] MongoDB not found. Please install it." -ForegroundColor Red
exit 1
