<?php
if (!defined('FLUX_ROOT')) exit;
$this->loginRequired();
$tbl = Flux::config('FluxTables.ServiceDeskTable'); 
$tblcat = Flux::config('FluxTables.ServiceDeskCatTable'); 
$tblsettings = Flux::config('FluxTables.ServiceDeskSettingsTable'); 

$charsql = $server->connection->getStatement("SELECT * FROM {$server->charMapDatabase}.char WHERE account_id = ?");
$charsql->execute(array($session->account->account_id));
$charlist = $charsql->fetchAll();
$charselect=NULL;
if(!$charlist){
	$charselect='<option value="-1">No Chars Available</option>';
} else {
	$charselect='<option value="0">All Characters</option>';
	foreach($charlist as $char){$charselect.='<option value="'. $char->char_id .'">'. $char->name .'</option>';}
}

$catsql = $server->connection->getStatement("SELECT * FROM {$server->loginDatabase}.$tblcat WHERE display = 1");
$catsql->execute();
$catlist = $catsql->fetchAll();

if(isset($_POST['account_id'])){
	$char_id	= intval($_POST['char_id']);
	$category	= intval($_POST['category']);
	$subject = isset($_POST['subject']) && is_string($_POST['subject']) ? trim($_POST['subject']) : '';
	$text = isset($_POST['text']) && is_string($_POST['text']) ? trim($_POST['text']) : '';
	if ($subject === '' || $text === '') {
		$session->setMessageData('Please enter a subject and description for your ticket.');
		$this->redirect($this->url('servicedesk', 'create'));
		return;
	}

	$validateHttpsUrl = static function ($value) {
		if ($value === null || $value === '') {
			return '0';
		}
		if (!is_string($value)) {
			return false;
		}

		$value = trim($value);
		$scheme = parse_url($value, PHP_URL_SCHEME);
		if (!filter_var($value, FILTER_VALIDATE_URL) || strtolower((string)$scheme) !== 'https') {
			return false;
		}

		return $value;
	};

	$sslink = $validateHttpsUrl(isset($_POST['sslink']) ? $_POST['sslink'] : null);
	$chatlink = $validateHttpsUrl(isset($_POST['chatlink']) ? $_POST['chatlink'] : null);
	$videolink = $validateHttpsUrl(isset($_POST['videolink']) ? $_POST['videolink'] : null);
	if ($sslink === false || $chatlink === false || $videolink === false) {
		$session->setMessageData('Please use valid HTTPS links only.');
		$this->redirect($this->url('servicedesk', 'create'));
		return;
	}

	$subject = htmlentities($subject, ENT_QUOTES, 'UTF-8');
	$text = htmlentities($text, ENT_QUOTES, 'UTF-8');
	$ip = $_SERVER['REMOTE_ADDR'];

	$sql = "INSERT INTO {$server->loginDatabase}.$tbl (account_id, char_id, category, sslink, chatlink, videolink, subject, text, ip, curemail, lastreply)";
	$sql .= "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)";
	$sth = $server->connection->getStatement($sql);
	$sth->execute(array($session->account->account_id, $char_id, $category, $sslink, $chatlink, $videolink, $subject, $text, $ip, $session->account->email));

	if(Flux::config('DiscordUseWebhook')) {
		if(Flux::config('DiscordSendOnNewTicket')) {
			sendtodiscord(Flux::config('DiscordWebhookURL'), 'New Ticket Created: '. $subject);
		}
	}
	
	// Send email to all staff with enable email setting.
	$sth = $server->connection->getStatement("SELECT * FROM {$server->loginDatabase}.$tblsettings WHERE emailalerts = 1");
	$sth->execute();
	$staff = $sth->fetchAll();
	if($staff){
		foreach($staff as $staffrow){
			$catsql = $server->connection->getStatement("SELECT * FROM {$server->loginDatabase}.$tblcat WHERE cat_id = ?");
			$catsql->execute(array($category));
			$catlist = $catsql->fetch();
			$stsql = $server->connection->getStatement("SELECT * FROM {$server->loginDatabase}.login WHERE account_id = ?");
			$stsql->execute(array($staffrow->account_id));
			$stlist = $stsql->fetch();
			$email = $stlist->email;
			
			require_once 'Flux/Mailer.php';
			$name = $session->loginAthenaGroup->serverName;
			$mail = new Flux_Mailer();
			$sent = $mail->send($email, 'New Ticket Created', 'newticket', array(
				'Category'		=> $catlist->name,
				'Subject'		=> $subject,
				'Text'			=> $text
			));
		}
	}
	$this->redirect($this->url('servicedesk','index'));
}
?>
