@echo off
rem Atualizador do Dois Ceus. Baixa so as partes do jogo que mudaram, confere tudo e troca os arquivos.
rem Deixe este arquivo na pasta do jogo e de dois cliques. Ele nao mexe em mais nada do computador.
chcp 65001 >nul
title Atualizar Dois Ceus
set "DC_BAT=%~f0"
set "DC_PASTA=%~dp0"
powershell -NoProfile -Command "$t=[IO.File]::ReadAllText($env:DC_BAT,[Text.Encoding]::UTF8); & ([scriptblock]::Create($t.Substring($t.LastIndexOf('#COMECO#')+8)))"
echo.
if not defined DC_TESTE pause
exit /b
#COMECO#
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$site = if ($env:DC_SITE) { $env:DC_SITE } else { 'https://raw.githubusercontent.com/rodrigaomenezes/dois-ceus/windows/' }
function Diz($t, $c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Sha($bytes, $n) { $s = [Security.Cryptography.SHA256]::Create(); try { ([BitConverter]::ToString($s.ComputeHash($bytes, 0, $n))).Replace('-', '').ToLower() } finally { $s.Dispose() } }
function ShaArquivo($p) { $s = [Security.Cryptography.SHA256]::Create(); $f = [IO.File]::OpenRead($p); try { ([BitConverter]::ToString($s.ComputeHash($f))).Replace('-', '').ToLower() } finally { $f.Dispose(); $s.Dispose() } }
function Le($f, $n) { $b = New-Object byte[] $n; $k = 0; while ($k -lt $n) { $r = $f.Read($b, $k, $n - $k); if ($r -le 0) { break }; $k += $r }; if ($k -ne $n) { return $null }; return ,$b }
$tmp = $null; $cli = $null
try {
    Diz ''; Diz '  DOIS CÉUS - ATUALIZADOR' 'Yellow'; Diz ''
    $pasta = $env:DC_PASTA.TrimEnd('\', '/')
    $sub = Join-Path $pasta 'DoisCeus-Windows'
    if (-not (Test-Path -LiteralPath (Join-Path $pasta 'DoisCeus.exe')) -and (Test-Path -LiteralPath (Join-Path $sub 'DoisCeus.exe'))) { $pasta = $sub }
    Diz "  Pasta: $pasta"
    Add-Type -AssemblyName System.Net.Http
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
    $cli = New-Object System.Net.Http.HttpClient; $cli.Timeout = [TimeSpan]::FromMinutes(10)
    function Baixa($nome) {
        for ($v = 1; ; $v++) {
            try { return ,($cli.GetByteArrayAsync($site + $nome).GetAwaiter().GetResult()) }
            catch { if ($v -ge 4) { throw 'Não consegui baixar. Confira a internet e abra o atualizador de novo: ele continua de onde parou.' }; Start-Sleep -Seconds (2 * $v) }
        }
    }
    $txt = [Text.Encoding]::UTF8.GetString((Baixa 'versao.json')); $nova = $txt | ConvertFrom-Json
    # o que ja esta certo aqui?
    Diz '  Conferindo os arquivos...'
    $mudou = @(); foreach ($a in $nova.arquivos) { $p = Join-Path $pasta $a.nome; if (-not (Test-Path -LiteralPath $p) -or (Get-Item -LiteralPath $p).Length -ne $a.tamanho -or (ShaArquivo $p) -ne $a.sha256) { $mudou += $a } }
    if ($mudou.Count -eq 0) { try { [IO.File]::WriteAllText((Join-Path $pasta 'versao.json'), $txt) } catch {}; Diz ''; Diz "  Você já está na versão mais nova ($($nova.versao))." 'Green'; return }
    # onde achar, no jogo que ja esta aqui, os pedacos que nao mudaram
    $mapa = Join-Path $pasta 'versao.json'; $local = @{}
    if (Test-Path -LiteralPath $mapa) {
        try { $velha = [IO.File]::ReadAllText($mapa) | ConvertFrom-Json; foreach ($a in $velha.arquivos) { $p = Join-Path $pasta $a.nome; if (Test-Path -LiteralPath $p) { $pos = [long]0; foreach ($q in $a.pedacos) { $local[$q[0]] = @($p, $pos); $pos += [long]$q[1] } } } } catch { $local = @{} }
    }
    $base = if ($env:TEMP) { $env:TEMP } else { [IO.Path]::GetTempPath() }
    $tmp = Join-Path $base 'DoisCeus-atualiza'; [void][IO.Directory]::CreateDirectory($tmp)
    $falta = @{}; $total = [long]0; foreach ($a in $mudou) { foreach ($q in $a.pedacos) { if (-not $local.ContainsKey($q[0]) -and -not $falta.ContainsKey($q[0])) { $falta[$q[0]] = 1; $total += [long]$q[2] } } }
    Diz ("  Versão nova: {0}. Para baixar: {1:N1} MB" -f $nova.versao, ($total / 1MB)) 'Cyan'; Diz ''
    $veio = [long]0; $contou = @{}
    function Pedaco($q) {
        $h = $q[0]; $n = [int]$q[1]
        if ($local.ContainsKey($h)) { # aproveita o que ja esta na pasta, conferindo
            $f = [IO.File]::OpenRead($local[$h][0]); try { [void]$f.Seek($local[$h][1], 'Begin'); $b = Le $f $n } finally { $f.Dispose() }
            if ($b -and (Sha $b $n) -eq $h) { return ,$b }
        }
        $g = Join-Path $tmp ($h.Substring(0, 32) + '.gz')
        for ($v = 1; $v -le 3; $v++) {
            if (-not (Test-Path -LiteralPath $g)) { $z = Baixa ('p/' + $h.Substring(0, 32) + '.gz'); [IO.File]::WriteAllBytes("$g.meio", $z); Move-Item -LiteralPath "$g.meio" -Destination $g -Force }
            $b = $null; try { $f = [IO.File]::OpenRead($g); $z = New-Object IO.Compression.GZipStream($f, [IO.Compression.CompressionMode]::Decompress); try { $b = Le $z $n } finally { $z.Dispose(); $f.Dispose() } } catch {}
            if ($b -and (Sha $b $n) -eq $h) { return ,$b }
            Remove-Item -LiteralPath $g -Force -ErrorAction SilentlyContinue
        }
        throw 'Uma parte do jogo chegou estragada três vezes. Tente de novo daqui a alguns minutos.'
    }
    foreach ($a in $mudou) {
        $sai = [IO.File]::Create((Join-Path $tmp ($a.nome + '.novo')))
        try {
            foreach ($q in $a.pedacos) {
                $b = Pedaco $q; $sai.Write($b, 0, [int]$q[1])
                if ($falta.ContainsKey($q[0]) -and -not $contou.ContainsKey($q[0])) { $contou[$q[0]] = 1; $veio += [long]$q[2]; $pc = [int](100 * $veio / [Math]::Max($total, 1)); $k = [int]($pc / 4); Write-Host ("`r  [{0}{1}] {2,3}%  {3:N0} de {4:N0} MB " -f ('#' * $k), ('.' * (25 - $k)), $pc, ($veio / 1MB), ($total / 1MB)) -NoNewline -ForegroundColor White }
            }
        } finally { $sai.Dispose() }
        if ((ShaArquivo (Join-Path $tmp ($a.nome + '.novo'))) -ne $a.sha256) { throw "$($a.nome) não ficou igual ao original. Nada foi trocado. Tente de novo." }
    }
    Diz ''; Diz ''
    while (Get-Process -Name 'DoisCeus' -ErrorAction SilentlyContinue) { Diz '  O jogo está aberto. Feche-o e aperte Enter para continuar.' 'Yellow'; [void](Read-Host) }
    # so agora mexe na pasta: poe os novos ao lado, troca, e desfaz tudo se algo der errado
    Diz '  Trocando os arquivos...'; $feitos = @()
    foreach ($a in $mudou) { Copy-Item -LiteralPath (Join-Path $tmp ($a.nome + '.novo')) -Destination (Join-Path $pasta ($a.nome + '.novo')) -Force }
    try {
        foreach ($a in $mudou) {
            $p = Join-Path $pasta $a.nome; if (Test-Path -LiteralPath "$p.antigo") { Remove-Item -LiteralPath "$p.antigo" -Force }
            $tinha = Test-Path -LiteralPath $p; if ($tinha) { Move-Item -LiteralPath $p -Destination "$p.antigo" -Force }
            $feitos += ,@($p, $tinha); Move-Item -LiteralPath "$p.novo" -Destination $p -Force
        }
    } catch {
        foreach ($x in $feitos) { if ($x[1]) { if (Test-Path -LiteralPath $x[0]) { Remove-Item -LiteralPath $x[0] -Force -ErrorAction SilentlyContinue }; Move-Item -LiteralPath "$($x[0]).antigo" -Destination $x[0] -Force } }
        foreach ($a in $mudou) { Remove-Item -LiteralPath (Join-Path $pasta ($a.nome + '.novo')) -Force -ErrorAction SilentlyContinue }
        throw 'O Windows não deixou trocar os arquivos. Seu jogo continua como estava. Feche o jogo, espere o OneDrive terminar e tente de novo.'
    }
    [IO.File]::WriteAllText($mapa, $txt)
    foreach ($x in $feitos) { Remove-Item -LiteralPath "$($x[0]).antigo" -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Diz ''; Diz "  Pronto! Dois Céus atualizado para $($nova.versao)." 'Green'
    if (-not $env:DC_TESTE) { $r = Read-Host '  Abrir o jogo agora? (S/N)'; if ($r -match '^[sS]') { Start-Process -FilePath (Join-Path $pasta 'DoisCeus.exe') -WorkingDirectory $pasta } }
} catch {
    Diz ''; Diz "  Não deu certo: $($_.Exception.Message)" 'Red'
    if ($env:DC_TESTE) { Diz $_.ScriptStackTrace }
} finally { if ($cli) { $cli.Dispose() } }
