param([string]$Address,[int]$Port=7443)
$ErrorActionPreference='Stop'
if(!$Address){$Address=Read-Host 'Relay DNS or IP (127.0.0.1 for local test)'}
$Address=$Address.Trim().ToLowerInvariant()
if($Address -notmatch '^[a-z0-9][a-z0-9.-]{0,251}[a-z0-9]$' -or $Port -lt 1024 -or $Port -gt 65535){throw 'Use a valid DNS name/IPv4 address and port 1024-65535.'}
$dir=Join-Path $PSScriptRoot 'relay-private'
$op=Join-Path $PSScriptRoot 'controller.json'
$node=Join-Path $PSScriptRoot 'node.exe'
if(!(Test-Path -LiteralPath $node)){throw 'Bundled Node.js missing'}
if(Test-Path -LiteralPath $dir){throw 'Existing relay identity: use Relay.cmd, do not overwrite.'}
[IO.Directory]::CreateDirectory($dir)|Out-Null
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $dir '/inheritance:r' '/grant:r' ("*"+$sid+":(OI)(CI)(F)") '*S-1-5-18:(OI)(CI)(F)' | Out-Null
if($LASTEXITCODE){throw 'Cannot protect the relay identity'}
$admin=(& $node -p "require('crypto').randomBytes(32).toString('hex')").Trim()
$pw=(& $node -p "require('crypto').randomBytes(32).toString('hex')").Trim()
$ip=[Net.IPAddress]::None
$isIP=[Net.IPAddress]::TryParse($Address,[ref]$ip)
$san=if($isIP){"IPAddress=$Address"}else{"DNS=$Address"}
$cert=New-SelfSignedCertificate -Subject "CN=$Address" -Type Custom -KeyAlgorithm RSA -KeyLength 3072 -KeyExportPolicy Exportable -KeyUsage DigitalSignature,KeyEncipherment -TextExtension @("2.5.29.17={text}$san",'2.5.29.37={text}1.3.6.1.5.5.7.3.1') -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter (Get-Date).AddYears(2)
try{
Export-PfxCertificate -Cert $cert -FilePath (Join-Path $dir 'relay.pfx') -Password (ConvertTo-SecureString $pw -AsPlainText -Force) -ChainOption EndEntityCertOnly|Out-Null
$ca="-----BEGIN CERTIFICATE-----" + [Environment]::NewLine + [Convert]::ToBase64String($cert.RawData,[Base64FormattingOptions]::InsertLineBreaks) + [Environment]::NewLine + "-----END CERTIFICATE-----" + [Environment]::NewLine
$utf=[Text.UTF8Encoding]::new($false)
$hostToBind=if($Address -eq '127.0.0.1'){'127.0.0.1'}else{'0.0.0.0'}
[IO.File]::WriteAllText((Join-Path $dir 'relay.json'),(@{host=$hostToBind;port=$Port;admin=$admin;pfxPassword=$pw}|ConvertTo-Json),$utf)
[IO.File]::WriteAllText((Join-Path $dir 'controller.json'),(@{url="https://$($Address):$Port";ca=$ca;key=$admin}|ConvertTo-Json),$utf)
Write-Host "Controller config is in relay-private\controller.json. Copy it privately to your controller, not to workers."
& $node (Join-Path $PSScriptRoot 'vweb.cjs') relay $dir
}finally{Remove-Item -LiteralPath ("Cert:\CurrentUser\My\"+$cert.Thumbprint) -ErrorAction SilentlyContinue}
