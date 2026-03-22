# Find duplicate files across all removable drives
# This script lists all files on removable drives, groups by file size, and finds duplicates

# Get all removable drives
$removableDrives = Get-WmiObject Win32_LogicalDisk | Where-Object { $_.DriveType -eq 2 } | Select-Object -ExpandProperty DeviceID

# Collect file lists from each drive
$fileLists = @()
foreach ($drive in $removableDrives) {
    $csvPath = "$drive\filelist.csv"
    Get-ChildItem $drive -Recurse -File | Select-Object FullName,Length | Export-Csv $csvPath -NoTypeInformation
    $fileLists += $csvPath
}

# Combine all file lists, filter, group, and find duplicates
$allFiles = Get-Content $fileLists | ConvertFrom-Csv | Where-Object { $_.FullName.Length -lt 255 }
$duplicates = $allFiles | Group-Object Length | Where-Object { $_.Count -gt 1 } | ForEach-Object { $_.Group }

# Export duplicates to user profile
$dupCsv = "$env:USERPROFILE\duplicates.csv"
$duplicates | Export-Csv $dupCsv -NoTypeInformation
Write-Host "Duplicate files exported to $dupCsv"
