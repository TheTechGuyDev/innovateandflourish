<?php
// Server side of the admin. Content lives in the GitHub repository: publishing makes one
// commit, GitHub builds the site and uploads it. Logins are kept outside the web folder.
declare(strict_types=1);
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');
header('X-Content-Type-Options: nosniff');

final class Stop extends Exception {}
function reply(array $data, int $code = 200): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function stop(string $message, int $code = 400): void { throw new Stop($message, $code); }
set_exception_handler(function (Throwable $e): void {
    if ($e instanceof Stop) reply(['error' => $e->getMessage()], $e->getCode());
    error_log('admin: ' . $e->getMessage() . ' at line ' . $e->getLine());
    reply(['error' => 'Something went wrong on the server. Nothing was published.'], 500);
});

$config = is_file(__DIR__ . '/../config.php') ? require __DIR__ . '/../config.php' : [];
define('DATA', $config['data_dir'] ?? dirname(__DIR__, 2) . '/iaf-admin-data');
const CONTENT = 'content/content.json';
if (empty($config['admin_email']) || empty($config['admin_hash']) || empty($config['repo_token']) || empty($config['repo'])) stop('The admin is not set up yet. Three GitHub secrets are still missing.', 503);
if (!is_dir(DATA) && !@mkdir(DATA, 0700, true)) { error_log('admin: cannot create ' . DATA); stop('The server cannot store logins. Check the folder permissions in cPanel.', 500); }

// ---- Logins -------------------------------------------------------------------
/** Reads, changes and saves a small data file while no other request can touch it. */
function store(string $file, callable $change): mixed {
    $h = fopen(DATA . "/$file", 'c+');
    if (!$h) throw new RuntimeException("cannot open $file");
    chmod(DATA . "/$file", 0600);
    flock($h, LOCK_EX);
    $old = stream_get_contents($h);
    $data = $old === '' ? null : json_decode($old, true, 32, JSON_THROW_ON_ERROR);
    try {
        $result = $change($data);
        $new = json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        if ($new !== $old) { rewind($h); ftruncate($h, 0); fwrite($h, $new); fflush($h); }
        return $result;
    } finally { flock($h, LOCK_UN); fclose($h); }
}
function users(?callable $change = null): array {
    global $config;
    return store('users.json', function (&$u) use ($change, $config) {
        // The first login comes from the GitHub secrets. After that, this file is what counts.
        if (!$u) $u = [['email' => strtolower(trim($config['admin_email'])), 'name' => 'Admin', 'hash' => $config['admin_hash'], 'v' => 1]];
        if ($change) $change($u);
        return $u;
    });
}
function throttle(string $key, int $max, int $seconds, bool $add): bool {
    return store('attempts.json', function (&$a) use ($key, $max, $seconds, $add) {
        $now = time();
        foreach ($a ?? [] as $k => $t) { $a[$k] = array_values(array_filter($t, fn($x) => $x > $now - 3600)); if (!$a[$k]) unset($a[$k]); }
        $k = hash('sha256', $key);
        $recent = count(array_filter($a[$k] ?? [], fn($x) => $x > $now - $seconds));
        if ($add) $a[$k][] = $now;
        return $recent < $max;
    });
}

$secure = ($_SERVER['HTTPS'] ?? '') === 'on' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https' || (string) ($_SERVER['SERVER_PORT'] ?? '') === '443';
if (!$secure && empty($config['allow_http'])) stop('Open the admin over https.', 403);
if (!is_dir(DATA . '/sessions')) mkdir(DATA . '/sessions', 0700, true);
ini_set('session.gc_maxlifetime', '28800');
ini_set('session.gc_probability', '1');
ini_set('session.gc_divisor', '100');
ini_set('session.use_strict_mode', '1');
session_save_path(DATA . '/sessions');
session_name($secure ? '__Secure-iaf-admin' : 'iaf-admin');
session_set_cookie_params(['lifetime' => 0, 'path' => '/admin/', 'secure' => $secure, 'httponly' => true, 'samesite' => 'Strict']);
session_start();
$_SESSION['csrf'] ??= bin2hex(random_bytes(24));

$me = null;
if (isset($_SESSION['email']) && time() - ($_SESSION['seen'] ?? 0) < 28800) {
    foreach (users() as $u) if ($u['email'] === $_SESSION['email'] && $u['v'] === $_SESSION['v']) $me = $u;
    if ($me) $_SESSION['seen'] = time();
}
$action = (string) ($_GET['a'] ?? '');
$post = $_SERVER['REQUEST_METHOD'] === 'POST';
if ($post && !hash_equals($_SESSION['csrf'], (string) ($_SERVER['HTTP_X_CSRF'] ?? ''))) stop('Your session ended. Sign in again.', 401);
$in = [];
if ($post && str_starts_with($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) {
    $raw = file_get_contents('php://input', false, null, 0, 3_000_001);
    if (strlen($raw) > 3_000_000) stop('That is too much text to publish at once.', 413);
    $in = json_decode($raw, true, 64);
    if (!is_array($in)) stop('The request could not be read.');
}
$text = fn(string $k, int $max = 200): string => is_string($in[$k] ?? null) ? mb_substr(trim($in[$k]), 0, $max) : '';
$people = fn(): array => array_map(fn($u) => ['email' => $u['email'], 'name' => $u['name']], users());
function good_password(string $p): string {
    if (strlen($p) < 12) stop('Use a password of at least 12 characters.', 422);
    if (strlen($p) > 72) stop('Use a password of at most 72 characters.', 422);
    return password_hash($p, PASSWORD_BCRYPT, ['cost' => 11]);
}

if ($action === 'session') reply(['csrf' => $_SESSION['csrf'], 'user' => $me ? ['email' => $me['email'], 'name' => $me['name']] : null]);

if ($action === 'login' && $post) {
    $email = strtolower($text('email'));
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    if (!throttle("ip $ip", 10, 900, false) || !throttle("user $email", 10, 900, false)) stop('Too many attempts. Wait 15 minutes, then try again.', 429);
    $found = null;
    foreach (users() as $u) if ($u['email'] === $email) $found = $u;
    // Always check a password, so the answer takes the same time for unknown emails
    $ok = password_verify((string) ($in['password'] ?? ''), $found['hash'] ?? '$2y$11$inZgQNbFjHyETItPbhEdXuP24hTGI59uqH12qzTIRo7vzHK1xIhMC');
    if (!$found || !$ok) { throttle("ip $ip", 10, 900, true); throttle("user $email", 10, 900, true); stop('The email or password is not correct.', 401); }
    session_regenerate_id(true);
    $_SESSION = ['email' => $found['email'], 'v' => $found['v'], 'seen' => time(), 'csrf' => bin2hex(random_bytes(24))];
    reply(['csrf' => $_SESSION['csrf'], 'user' => ['email' => $found['email'], 'name' => $found['name']]]);
}
if ($action === 'logout' && $post) { $_SESSION = []; session_destroy(); reply(['ok' => true]); }

if (!$me) stop('Sign in to continue.', 401);
session_write_close();

// ---- People --------------------------------------------------------------------
if ($action === 'people' && !$post) reply(['people' => $people()]);
if (in_array($action, ['person-add', 'person-remove', 'password'], true) && $post) {
    // Changing who can sign in needs the person's own password again
    if (!throttle("confirm {$me['email']}", 8, 900, false)) stop('Too many attempts. Wait 15 minutes, then try again.', 429);
    if (!password_verify((string) ($in['current'] ?? ''), $me['hash'])) { throttle("confirm {$me['email']}", 8, 900, true); stop('Your current password is not correct.', 422); }
}
if ($action === 'person-add' && $post) {
    $email = strtolower($text('email')); $name = $text('name', 80);
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) stop('Check the email address.', 422);
    if ($name === '') stop('Enter a name.', 422);
    $hash = good_password((string) ($in['password'] ?? ''));
    users(function (&$u) use ($email, $name, $hash) {
        foreach ($u as $x) if ($x['email'] === $email) stop('That person can already sign in.', 422);
        $u[] = ['email' => $email, 'name' => $name, 'hash' => $hash, 'v' => random_int(1, PHP_INT_MAX >> 12)];
    });
    reply(['people' => $people()]);
}
if ($action === 'person-remove' && $post) {
    $email = strtolower($text('email'));
    if ($email === $me['email']) stop('You cannot remove yourself.', 422);
    users(function (&$u) use ($email) { $u = array_values(array_filter($u, fn($x) => $x['email'] !== $email)); });
    reply(['people' => $people()]);
}
if ($action === 'password' && $post) {
    $hash = good_password((string) ($in['password'] ?? ''));
    $v = random_int(1, PHP_INT_MAX >> 12);
    users(function (&$u) use ($me, $hash, $v) { foreach ($u as &$x) if ($x['email'] === $me['email']) { $x['hash'] = $hash; $x['v'] = $v; } });
    session_start(); $_SESSION['v'] = $v; session_write_close(); // signs out every other device
    reply(['ok' => true]);
}

// ---- Where contact form messages go. Kept on the server because the repository is public.
if ($action === 'settings') {
    if ($post) {
        $to = $text('contact_to');
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) stop('Check the email address.', 422);
        store('settings.json', function (&$s) use ($to) { $s = ['contact_to' => $to] + ($s ?? []); });
    }
    $saved = is_file(DATA . '/settings.json') ? json_decode((string) file_get_contents(DATA . '/settings.json'), true) : [];
    reply(['contact_to' => $saved['contact_to'] ?? $config['to'] ?? '']);
}

// ---- GitHub --------------------------------------------------------------------
function github(string $method, string $path, ?array $body = null, bool $raw = false): mixed {
    global $config;
    $c = curl_init(($config['github'] ?? 'https://api.github.com') . "/repos/{$config['repo']}$path");
    curl_setopt_array($c, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 40, CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $config['repo_token'], 'User-Agent: iaf-admin', 'X-GitHub-Api-Version: 2022-11-28', 'Content-Type: application/json', 'Accept: application/vnd.github' . ($raw ? '.raw' : '') . '+json'],
    ]);
    if ($body !== null) curl_setopt($c, CURLOPT_POSTFIELDS, json_encode($body, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
    $out = curl_exec($c); $code = curl_getinfo($c, CURLINFO_RESPONSE_CODE); $err = curl_error($c);
    if ($out === false) { error_log("admin: GitHub $method $path: $err"); stop('GitHub did not answer. Try again in a minute.', 502); }
    if ($code >= 300) {
        error_log("admin: GitHub $method $path: $code " . substr((string) $out, 0, 300));
        if ($code === 401) stop('GitHub refused the access token. It may have expired: make a new one and update CONTENT_TOKEN.', 502);
        if ($code === 403) stop('The access token is not allowed to change the website repository. Check its permissions.', 502);
        if ($code === 404) stop('GitHub could not find that. Check that the access token covers the website repository.', 502);
        if ($code === 409 || $code === 422) stop('Someone else published at the same time. Reload the admin and try again.', 409);
        stop('GitHub reported a problem. Try again in a minute.', 502);
    }
    return $raw ? $out : json_decode($out, true, 512, JSON_THROW_ON_ERROR);
}
/** The newest commit, its files and the current content. */
function head(): array {
    $commit = github('GET', '/git/ref/heads/main')['object']['sha'];
    $tree = github('GET', "/git/commits/$commit")['tree']['sha'];
    $files = [];
    foreach (github('GET', "/git/trees/$tree?recursive=1")['tree'] as $f) if ($f['type'] === 'blob') $files[$f['path']] = $f['sha'];
    return ['commit' => $commit, 'tree' => $tree, 'files' => $files];
}
$isSha = fn($s): bool => is_string($s) && preg_match('/^[0-9a-f]{40}$/D', $s) === 1;
$isImage = fn($s): bool => is_string($s) && preg_match('/^[a-z0-9][a-z0-9-]{0,80}(\.(png|jpg|webp))?$/D', $s) === 1;
$imagePath = fn(string $n): string => 'static/images/' . (str_contains($n, '.') ? $n : "$n.webp");

if ($action === 'load') {
    $h = head();
    $images = [];
    foreach ($h['files'] as $path => $sha) if (str_starts_with($path, 'static/images/')) {
        $n = substr($path, 14); $n = str_ends_with($n, '.webp') ? substr($n, 0, -5) : $n;
        if ($isImage($n)) $images[$n] = $sha;
    }
    reply(['commit' => $h['commit'], 'base' => $h['files'][CONTENT], 'images' => $images, 'content' => json_decode(github('GET', '/git/blobs/' . $h['files'][CONTENT], null, true))]);
}

if ($action === 'image') { // pictures that are saved but not on the live site yet
    $sha = $_GET['sha'] ?? '';
    if (!$isSha($sha)) stop('No such picture.', 404);
    $data = github('GET', "/git/blobs/$sha", null, true);
    $info = @getimagesizefromstring($data);
    if (!$info || !in_array($info[2], [IMAGETYPE_WEBP, IMAGETYPE_PNG, IMAGETYPE_JPEG], true)) stop('No such picture.', 404);
    header('Content-Type: ' . $info['mime']);
    header('Cache-Control: private, max-age=86400');
    echo $data;
    exit;
}

if ($action === 'upload' && $post) {
    $f = $_FILES['file'] ?? null;
    if (!$f || is_array($f['error']) || $f['error'] !== UPLOAD_ERR_OK) stop('The picture did not arrive. It may be too large.', 422);
    if ($f['size'] > 12_000_000) stop('Use a picture under 12 MB.', 413);
    $info = @getimagesize($f['tmp_name']);
    if (!$info || !in_array($info[2], [IMAGETYPE_WEBP, IMAGETYPE_PNG, IMAGETYPE_JPEG], true)) stop('Use a JPG, PNG or WebP picture.', 422);
    [$w, $h] = $info;
    if ($w < 1 || $h < 1 || $w * $h > 40_000_000) stop('That picture has too many pixels. Make it smaller first.', 422);
    if (!function_exists('imagewebp')) stop('This server cannot process pictures. Ask the host to turn on GD with WebP.', 500);
    ini_set('memory_limit', '512M');
    // Redrawing the picture drops anything hidden in the file, such as location data or code
    $im = @imagecreatefromstring((string) file_get_contents($f['tmp_name']));
    if (!$im) stop('That picture could not be opened.', 422);
    imagepalettetotruecolor($im);
    if ($w > 1920) { $im = imagescale($im, 1920, (int) round($h * 1920 / $w), IMG_BICUBIC); $w = imagesx($im); $h = imagesy($im); }
    imagealphablending($im, false); imagesavealpha($im, true);
    ob_start(); imagewebp($im, null, 82); $webp = (string) ob_get_clean();
    if ($webp === '') throw new RuntimeException('webp encoding failed');
    reply(['sha' => github('POST', '/git/blobs', ['content' => base64_encode($webp), 'encoding' => 'base64'])['sha'], 'width' => $w, 'height' => $h]);
}

if ($action === 'publish' && $post) {
    $c = $in['content'] ?? null;
    if (!is_array($c) || !is_array($c['site'] ?? null) || !is_array($c['pages'] ?? null) || !is_array($c['posts'] ?? null)) stop('The content is incomplete, so nothing was published.', 422);
    $seen = [];
    foreach ([...$c['pages'], ...$c['posts']] as $p) {
        $slug = $p['slug'] ?? null;
        if (!is_string($slug) || ($slug !== '' && (!preg_match('/^[a-z0-9]+(-[a-z0-9]+)*$/D', $slug) || strlen($slug) > 90 || in_array($slug, ['admin', 'images', 'fonts', 'content', 'cgi-bin', '404'], true)))) stop('A page address is not allowed. Use small letters, numbers and dashes.', 422);
        if (isset($seen[$slug])) stop("Two pages share the address \"$slug\".", 422);
        $seen[$slug] = true;
    }
    if (!isset($seen['']) || !empty(array_filter($c['pages'], fn($p) => $p['slug'] === '' && !empty($p['hidden'])))) stop('The home page must stay on the site.', 422);

    $h = head();
    if (($in['base'] ?? '') !== $h['files'][CONTENT]) stop('Someone else published after you opened the admin. Reload to get their changes first.', 409);
    // Keep empty objects as objects, exactly as the browser sent them
    $content = json_encode(json_decode($raw)->content, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n";
    $changes = [['path' => CONTENT, 'mode' => '100644', 'type' => 'blob', 'content' => $content]];
    foreach (is_array($in['added'] ?? null) ? $in['added'] : [] as $name => $sha) {
        if (!$isImage((string) $name) || str_contains((string) $name, '.') || !$isSha($sha)) stop('A picture name is not allowed.', 422);
        $changes[] = ['path' => $imagePath((string) $name), 'mode' => '100644', 'type' => 'blob', 'sha' => $sha];
    }
    foreach (is_array($in['removed'] ?? null) ? $in['removed'] : [] as $name) {
        if (!$isImage($name)) stop('A picture name is not allowed.', 422);
        if (isset($h['files'][$imagePath($name)])) $changes[] = ['path' => $imagePath($name), 'mode' => '100644', 'type' => 'blob', 'sha' => null];
    }
    $note = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $text('note', 120)) ?: 'Update website content';
    $tree = github('POST', '/git/trees', ['base_tree' => $h['tree'], 'tree' => $changes])['sha'];
    $commit = github('POST', '/git/commits', ['message' => "$note\n\nPublished from the admin by {$me['name']}", 'tree' => $tree, 'parents' => [$h['commit']], 'author' => ['name' => 'Website admin', 'email' => 'website@innovateandflourish.com']])['sha'];
    github('PATCH', '/git/refs/heads/main', ['sha' => $commit, 'force' => false]);
    $new = head();
    reply(['commit' => $commit, 'base' => $new['files'][CONTENT]]);
}

if ($action === 'history') {
    reply(['versions' => array_map(fn($c) => ['sha' => $c['sha'], 'date' => $c['commit']['author']['date'], 'message' => $c['commit']['message']], github('GET', '/commits?sha=main&per_page=30&path=' . CONTENT))]);
}
if ($action === 'version') {
    $sha = $_GET['sha'] ?? '';
    if (!$isSha($sha)) stop('No such version.', 404);
    reply(['content' => json_decode(github('GET', '/contents/' . CONTENT . "?ref=$sha", null, true))]);
}
stop('Unknown request.', 404);
