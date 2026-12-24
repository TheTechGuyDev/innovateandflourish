<?php
// Receives the contact form and emails it through a mailbox on this domain.
// The addresses and mailbox password come from config.php (see config.sample.php).
declare(strict_types=1);
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('X-Robots-Tag: noindex');

function done(bool $ok, string $message, int $code = 200): void {
    http_response_code($code);
    echo json_encode(['ok' => $ok, 'message' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}
function field(string $key, int $max): string {
    $v = $_POST[$key] ?? '';
    return is_string($v) ? mb_substr(trim($v), 0, $max) : '';
}

// Always answer in a form the page can read, even if the server fails
set_exception_handler(function (Throwable $e): void {
    error_log('contact.php: ' . $e->getMessage());
    done(false, 'The message was not sent because of a problem on our side. Please try again later.', 500);
});

/** Opens an encrypted connection to the mail server and returns it after the greeting. */
function smtp_open(string $host) {
    $tls = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'peer_name' => $host]]);
    $s = @stream_socket_client("ssl://$host:465", $no, $err, 15, STREAM_CLIENT_CONNECT, $tls);
    if (!$s) throw new RuntimeException("mail server connection failed: $no $err " . (error_get_last()['message'] ?? ''));
    stream_set_timeout($s, 15);
    smtp_expect($s, 220);
    smtp_say($s, 'EHLO innovateandflourish.com', 250);
    return $s;
}
function smtp_expect($s, int $want): void {
    do {
        $line = fgets($s, 1024);
        if ($line === false) throw new RuntimeException('mail server stopped answering');
    } while (isset($line[3]) && $line[3] === '-');
    if ((int) $line !== $want) throw new RuntimeException('mail server refused: ' . trim($line));
}
function smtp_say($s, string $text, int $want): void {
    fwrite($s, $text . "\r\n");
    smtp_expect($s, $want);
}
function smtp_send(array $c, string $replyTo, string $subject, string $body): void {
    $s = smtp_open($c['host']);
    smtp_say($s, 'AUTH LOGIN', 334);
    smtp_say($s, base64_encode($c['from']), 334);
    smtp_say($s, base64_encode($c['password']), 235);
    smtp_say($s, "MAIL FROM:<{$c['from']}>", 250);
    smtp_say($s, "RCPT TO:<{$c['to']}>", 250);
    smtp_say($s, 'DATA', 354);
    smtp_say($s, implode("\r\n", [
        'Date: ' . date('r'),
        "From: Innovate and Flourish website <{$c['from']}>",
        "To: <{$c['to']}>",
        "Reply-To: <$replyTo>",
        'Subject: =?UTF-8?B?' . base64_encode($subject) . '?=',
        'Message-ID: <' . bin2hex(random_bytes(12)) . '@innovateandflourish.com>',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        rtrim(chunk_split(base64_encode($body))),
        '.',
    ]), 250);
    fwrite($s, "QUIT\r\n");
    fclose($s);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') done(false, 'Please use the contact form.', 405);
$thanks = 'Thank you. Your message has been sent and we will reply as soon as possible.';
if (field('website', 200) !== '') done(true, $thanks); // hidden field that only bots fill in

$oneLine = fn(string $s): string => preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $s) ?? '';
$name    = $oneLine(field('name', 100));
$email   = field('email', 150);
$message = field('message', 5000);

if ($name === '' || $message === '') done(false, 'Please fill in your name and message.', 422);
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) done(false, 'Please check your email address.', 422);

$config = is_file(__DIR__ . '/config.php') ? require __DIR__ . '/config.php' : [];
// The admin can change who receives the messages
$saved = @json_decode((string) @file_get_contents(($config['data_dir'] ?? dirname(__DIR__) . '/iaf-admin-data') . '/settings.json'), true);
if (!empty($saved['contact_to'])) $config['to'] = $saved['contact_to'];
if (!filter_var($config['to'] ?? '', FILTER_VALIDATE_EMAIL) || !filter_var($config['from'] ?? '', FILTER_VALIDATE_EMAIL) || empty($config['password']) || empty($config['host'])) {
    error_log('contact.php: config.php is missing or incomplete');
    done(false, 'The message was not sent because the form is not set up yet.', 503);
}

// At most 5 messages an hour from one visitor
$file = sys_get_temp_dir() . '/iaf-contact-' . hash('sha256', $_SERVER['REMOTE_ADDR'] ?? '');
$recent = array_filter(array_map('intval', explode("\n", (string) @file_get_contents($file))), fn($t) => $t > time() - 3600);
if (count($recent) >= 5) done(false, 'You have sent several messages already. Please try again in an hour.', 429);

smtp_send($config, $email, "Website message from $name",
    "Name: $name\nEmail: $email\n\n$message\n");
@file_put_contents($file, implode("\n", [...$recent, time()]), LOCK_EX);
done(true, $thanks);
