<?php
if (!defined('FLUX_ROOT')) exit;
$this->loginRequired();
$option = trim($params->get('option'));
$staffid = filter_var($params->get('staffid'), FILTER_VALIDATE_INT, array('options' => array('min_range' => 1)));
$tbl = Flux::config('FluxTables.ServiceDeskSettingsTable');
$sth = $server->connection->getStatement("SELECT * FROM {$server->loginDatabase}.$tbl WHERE account_id = ?");
$sth->execute(array($session->account->account_id));
$staff = $sth->fetchAll();
if($staff){
	foreach($staff as $staffsess){}
}

if ($option === 'delete') {
if ($staffid === false || !isset($staffsess) || (int)$staffsess->team <= 1) {
	$this->redirect($this->url('servicedesk', 'staffsettings'));
	return;
}
$sth = $server->connection->getStatement("DELETE FROM {$server->loginDatabase}.$tbl WHERE account_id = ?");
$sth->execute(array($staffid));
$this->redirect($this->url('servicedesk', 'staffsettings'));
return;
}

if ($option === 'alerttoggle') {
if ($staffid === false || $staffid !== (int)$session->account->account_id) {
	$this->redirect($this->url('servicedesk', 'staffsettings'));
	return;
	}
$sth = $server->connection->getStatement("UPDATE {$server->loginDatabase}.$tbl SET emailalerts = CASE WHEN emailalerts = 1 THEN 0 ELSE 1 END WHERE account_id = ?");
$sth->execute(array((int)$session->account->account_id));
$this->redirect($this->url('servicedesk', 'staffsettings'));
return;
}

if (isset($_POST['account_id'])) {
$requestedAccountId = (int)$session->account->account_id;
$team = filter_var(isset($_POST['team']) ? $_POST['team'] : null, FILTER_VALIDATE_INT);
if ($team === false || !in_array($team, array(1, 2, 3), true)) {
	$session->setMessageData('Invalid staff team.');
	$this->redirect($this->url('servicedesk', 'staffsettings'));
	return;
}

$accountStatement = $server->connection->getStatement("SELECT account_id, userid FROM {$server->loginDatabase}.login WHERE account_id = ? AND sex != 'S' LIMIT 1");
$accountStatement->execute(array($requestedAccountId));
$account = $accountStatement->fetch();
if (!$account) {
	$session->setMessageData('Account not found.');
	$this->redirect($this->url('servicedesk', 'staffsettings'));
	return;
}

	$sth = $server->connection->getStatement("SELECT account_id FROM {$server->loginDatabase}.$tbl WHERE account_id = ?");
$sth->execute(array($account->account_id));
	$fetch = $sth->fetch();
if ($fetch) {
	$session->setMessageData('Account already exists!');
} else {
	$preferredName = isset($_POST['prefered_name']) && is_string($_POST['prefered_name']) ? trim($_POST['prefered_name']) : '';
	$emailAlerts = isset($_POST['emailalerts']) && $_POST['emailalerts'] === '1' ? 1 : 0;
	if ($preferredName === '') {
		$session->setMessageData('Please enter a preferred name.');
		$this->redirect($this->url('servicedesk', 'staffsettings'));
		return;
	}
	$sql = "INSERT INTO {$server->loginDatabase}.$tbl (account_id, account_name, prefered_name, team, emailalerts)";
	$sql .= "VALUES (?, ?, ?, ?, ?)";
	$sth = $server->connection->getStatement($sql);
	$sth->execute(array($account->account_id, $account->userid, $preferredName, $team, $emailAlerts));
	$this->redirect($this->url('servicedesk','staffsettings'));
	}
}

$rep = $server->connection->getStatement("SELECT * FROM {$server->loginDatabase}.$tbl ORDER BY account_id");
$rep->execute();
$stafflist = $rep->fetchAll();
?>
