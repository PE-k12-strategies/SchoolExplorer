# Deploy signup + approval email notifications (Resend - no Microsoft app password needed)
# Run in PowerShell from this project folder:
#   .\deploy-notify.ps1

$ErrorActionPreference = "Stop"
$ProjectRef = "jmmrsetieidkwycnfvkm"
$NotifySecret = "pe-notify-8f3k2m9x7q1w5n4r6t"
$DefaultAdminUrl = "https://pe-k12-strategies.github.io/SchoolExplorer/admin.html"

Write-Host ""
Write-Host "=== PE Dashboard - Email notification deploy (Resend) ===" -ForegroundColor Cyan
Write-Host ""

# 1. Supabase login
Write-Host "Step 1: Supabase login..." -ForegroundColor Yellow
$loggedIn = $false
try {
  npx supabase@latest projects list --output json 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) { $loggedIn = $true }
} catch {}

if (-not $loggedIn) {
  Write-Host ""
  Write-Host "Get a token at: https://supabase.com/dashboard/account/tokens" -ForegroundColor Yellow
  $token = Read-Host "Paste Supabase access token here (sbp_...)"
  if ([string]::IsNullOrWhiteSpace($token)) {
    npx supabase@latest login --no-browser
  } else {
    npx supabase@latest login --token $token
  }
  if ($LASTEXITCODE -ne 0) { throw "Supabase login failed" }
} else {
  Write-Host "Already logged in to Supabase." -ForegroundColor Green
}

# 2. Link project
Write-Host "Step 2: Linking project $ProjectRef..." -ForegroundColor Yellow
$tempDir = Join-Path $PSScriptRoot "supabase\.temp"
if (Test-Path $tempDir) {
  try { attrib -R $tempDir /S /D 2>$null | Out-Null } catch {}
}
npx supabase@latest link --project-ref $ProjectRef
if ($LASTEXITCODE -ne 0) {
  if (Test-Path $tempDir) {
    try { attrib -R $tempDir /S /D 2>$null | Out-Null } catch {}
  }
  npx supabase@latest link --project-ref $ProjectRef
}
if ($LASTEXITCODE -ne 0) {
  Write-Host "Link failed - deploy still works with --project-ref." -ForegroundColor Yellow
}

# 3. Resend API key (from https://resend.com/api-keys)
Write-Host ""
Write-Host "Step 3: Resend (sends email - no Outlook password needed)" -ForegroundColor Yellow
Write-Host "Get your API key at: https://resend.com/api-keys"
Write-Host ""
$resendKey = Read-Host "RESEND_API_KEY (starts with re_)"
if ([string]::IsNullOrWhiteSpace($resendKey)) {
  throw "RESEND_API_KEY is required"
}

$notifyEmail = Read-Host "NOTIFY_EMAIL - where admin alerts go (default: d.wieberdink@perkinseastman.com)"
if ([string]::IsNullOrWhiteSpace($notifyEmail)) {
  $notifyEmail = "d.wieberdink@perkinseastman.com"
}

$fromEmail = Read-Host "FROM_EMAIL (default: PE Dashboards <onboarding@resend.dev>)"
if ([string]::IsNullOrWhiteSpace($fromEmail)) {
  $fromEmail = "PE Dashboards <onboarding@resend.dev>"
}

$adminPageUrl = Read-Host "ADMIN_PAGE_URL (press Enter for default GitHub Pages admin URL)"
$adminUrl = if ($adminPageUrl) { $adminPageUrl } else { $DefaultAdminUrl }

# 4. Deploy Edge Functions
Write-Host ""
Write-Host "Step 4: Deploying notify-admin-signup..." -ForegroundColor Yellow
npx supabase@latest functions deploy notify-admin-signup --project-ref $ProjectRef
if ($LASTEXITCODE -ne 0) { throw "notify-admin-signup deploy failed" }

Write-Host "Step 5: Deploying notify-user-update..." -ForegroundColor Yellow
npx supabase@latest functions deploy notify-user-update --project-ref $ProjectRef
if ($LASTEXITCODE -ne 0) { throw "notify-user-update deploy failed" }

# 6. Set secrets (CLI: supabase secrets set, NOT functions secrets)
Write-Host "Step 6: Setting secrets..." -ForegroundColor Yellow
npx supabase@latest secrets set `
  "NOTIFY_SECRET=$NotifySecret" `
  "NOTIFY_EMAIL=$notifyEmail" `
  "RESEND_API_KEY=$resendKey" `
  "FROM_EMAIL=$fromEmail" `
  "ADMIN_PAGE_URL=$adminUrl" `
  --project-ref $ProjectRef
if ($LASTEXITCODE -ne 0) { throw "Setting secrets failed" }

# 7. SQL triggers
Write-Host ""
Write-Host "Step 7: Database triggers..." -ForegroundColor Yellow
$sqlPath = Join-Path $PSScriptRoot "sql\notify-admin-signup.sql"
npx supabase@latest db query --linked -f $sqlPath
if ($LASTEXITCODE -ne 0) {
  Write-Host "Run sql/notify-admin-signup.sql manually in Supabase SQL Editor." -ForegroundColor Red
}

$roleSqlPath = Join-Path $PSScriptRoot "sql\notify-user-update.sql"
npx supabase@latest db query --linked -f $roleSqlPath
if ($LASTEXITCODE -ne 0) {
  Write-Host "Run sql/notify-user-update.sql manually in Supabase SQL Editor." -ForegroundColor Red
} else {
  Write-Host "Database triggers installed." -ForegroundColor Green
}

Write-Host ""
Write-Host "=== Done ===" -ForegroundColor Green
Write-Host "Admin signup alerts go to: $notifyEmail"
Write-Host "Approval emails use Resend FROM: $fromEmail"
Write-Host "Test: approve a user on admin.html, or sign up on index.html"
Write-Host ""
