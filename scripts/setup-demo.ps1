$ErrorActionPreference = "Stop"

Set-Location (Split-Path -Parent $PSScriptRoot)

$password = [guid]::NewGuid().ToString("N") + "Aa1!"

$sql = @"
BEGIN;

INSERT INTO public.users
(username, password_hash, role, email_verified,
 is_verified, is_active, registration_date)
SELECT 'dide_local_demo',
       crypt('$password', gen_salt('bf', 10)),
       'user', true, true, true, now()
WHERE NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE username = 'dide_local_demo'
);

INSERT INTO public.event_type
(event_type_name, event_type_name_translations,
 active, public_, is_point, is_line,
 is_polygon, time_dependent)
SELECT v.tr, v.en, true, true, true, false, false, false
FROM (VALUES
    ('Çevre kirliliği', 'Environmental pollution'),
    ('Yol ve kaldırım hasarı', 'Road and pavement damage'),
    ('Atık ve çöp', 'Waste and litter'),
    ('Su birikintisi', 'Water accumulation'),
    ('Sokak aydınlatma sorunu', 'Street lighting issue')
) AS v(tr, en)
WHERE NOT EXISTS (
    SELECT 1 FROM public.event_type e
    WHERE e.event_type_name = v.tr
);

COMMIT;
"@

$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$result = $sql | docker compose -f docker-compose.app.yml exec -T db psql -U postgres -d dide_db -v ON_ERROR_STOP=1

if ($LASTEXITCODE -ne 0) {
    throw "Demo setup failed."
}

$result

Write-Host "Demo setup completed." -ForegroundColor Green
Write-Host "URL: http://localhost:3000"
Write-Host "Username: dide_local_demo"

if (($result | Where-Object { $_ -match "^INSERT 0 \d+$" } | Select-Object -First 1) -eq "INSERT 0 1") {
    Write-Host "Generated password: $password"
    Write-Host "If the account already existed, use its original password."
} else {
    Write-Host "Existing demo account preserved."
}