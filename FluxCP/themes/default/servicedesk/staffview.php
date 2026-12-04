<?php
if (!defined('FLUX_ROOT')) exit;
$this->loginRequired();
$safeHttpsUrl = static function ($value) {
	if (!is_string($value) || !filter_var($value, FILTER_VALIDATE_URL)) {
		return false;
	}

	if (strtolower((string)parse_url($value, PHP_URL_SCHEME)) !== 'https') {
		return false;
	}

	return htmlspecialchars($value, ENT_QUOTES, 'UTF-8');
};
?>
<?php if($ticketlist): ?>
<h2><?php echo Flux::message('SDHeaderID') ?><?php echo htmlspecialchars($trow->ticket_id) ?> - <?php echo htmlspecialchars($trow->subject) ?> - Staff Area</h2>
	<table class="vertical-table" width="100%">
		<tbody>
		<tr>
			<th>Account</th>
				<td><?php echo $this->linkToAccount($trow->account_id,''. $ticketaccount->userid .' ('.$trow->account_id.')') ?></td>
			<th>Characters Affected</th>
				<?php if($trow->char_id=='0'):?>
				<td><i>All Characters</i></td>
				<?php elseif($trow->char_id=='-1'):?>
				<td><i>None on account</i></td>
				<?php else:?>
				<td><?php echo $this->linkToCharacter($trow->char_id,$char->name) ?></td>
				<?php endif ?>
		</tr>
		<tr>
			<th>Category</th>
			<td><?php echo $catname ?></td>
			<th>Current Status</th>
			<td><?php echo htmlspecialchars($trow->status) ?></td>
		</tr>
		<tr>
			<th>Date/Time Submitted</th>
				<td><?php echo htmlspecialchars($trow->timestamp) ?></td>
			<th>Team</th>
				<td><?php if($trow->team=='1'): ?><?php echo Flux::message('SDGroup1') ?>
				<?php elseif($trow->team=='2'): ?><?php echo Flux::message('SDGroup2') ?>
				<?php elseif($trow->team=='3'): ?><?php echo Flux::message('SDGroup3') ?>
				<?php endif ?></td>
		</tr>
		<tr>
			<th>Subject</th>
				<td colspan="3"><?php echo nl2br($trow->subject) ?></td>
		</tr>
		<?php $chatlink = $safeHttpsUrl($trow->chatlink); ?>
		<?php if($chatlink !== false): ?>
		<tr>
			<th>Chat Logs</th>
			<td colspan="3"><a href="<?php echo $chatlink ?>" target="_blank" rel="noopener noreferrer"><?php echo $chatlink ?></a></td></tr>
		</tr>
		<?php endif ?>
		<?php $sslink = $safeHttpsUrl($trow->sslink); ?>
		<?php if($sslink !== false): ?>
		<tr>
			<th>Screenshots</th>
			<td colspan="3"><a href="<?php echo $sslink ?>" target="_blank" rel="noopener noreferrer"><img src="<?php echo $sslink ?>" width="100px" height="100"></a></td></tr>
		</tr>
		<?php endif ?>
		<?php $videolink = $safeHttpsUrl($trow->videolink); ?>
		<?php if($videolink !== false): ?>
		<tr>
			<th>Video Capture</th>
			<td colspan="3"><?php echo $videolink ?></td></tr>
		</tr>
		<?php endif ?>
		<tr>
			<th>Report<br />&nbsp;<br />&nbsp;<br />&nbsp;</th>
			<td colspan="3"><?php echo htmlspecialchars($trow->text) ?></td></tr>
		</tr>
		</tbody>
	</table>
	<br />

	<?php if($replylist): ?>
	<?php foreach($replylist as $rrow): ?>
	<table class="vertical-table" width="100%">
		<tbody>
		<tr>
			<th width="100">Reply By</th>
			<td><?php if($rrow->isstaff==1): ?>
					<font color="<?php echo htmlspecialchars(Flux::config('StaffReplyColour'), ENT_QUOTES, 'UTF-8') ?>"><?php echo htmlspecialchars($rrow->author, ENT_QUOTES, 'UTF-8') ?></font>
				<?php elseif($rrow->isstaff==0): ?>
					<?php echo htmlspecialchars($rrow->author, ENT_QUOTES, 'UTF-8') ?>
				<?php endif ?></td>
		</tr>
		<?php if($rrow->text!='0'): ?>
		<tr>
			<th>Response</th>
			<td><?php echo nl2br(stripslashes($rrow->text)) ?></td>
		</tr>

		<?php endif ?>
		<?php if($rrow->action!='0'): ?>
		<tr>
			<th>Action</th>
			<td><?php echo htmlspecialchars($rrow->action, ENT_QUOTES, 'UTF-8') ?></td>
		</tr>
		<?php endif ?>
		<tr>
			<th>Timestamp</th>
			<td><?php echo htmlspecialchars($rrow->timestamp, ENT_QUOTES, 'UTF-8') ?></td>
		</tr>
		</tbody>
	</table><br />
	<?php endforeach ?>
	<?php else: ?>
		<table class="vertical-table" width="100%">
		<tbody>
		<tr>
			<th>There are no replies to this ticket.</th>
		</tr>
		</tbody>
	</table>
	<?php endif ?>
	<br />

	<?php if($trow->status!='Resolved' || $trow->status!='Closed'): ?>
	<form action="<?php echo $this->urlWithQs ?>" method="post">
	<table class="vertical-table" width="100%">
		<tbody>
		<tr>
			<th width="100">Response</th>
			<td><textarea cols="30" rows="10" name="response" placeholder="Click here to enter a response."></textarea></td>
		</tr>
		<tr>
			<th>Actions</th>
			<td><table class="generic-form-table">
				<?php if($trow->status!="Resolved" && $trow->status!="Closed"): ?>
					<tr><td><?php echo Flux::message('SDRespTable1') ?>:</td><td><input type="radio" name="secact" value="1" checked="checked" /></td></tr>
					<tr><td><?php echo Flux::message('SDRespTable2') ?>:</td><td><input type="radio" name="secact" value="2" /></td></tr>
					<tr><td><?php echo Flux::message('SDRespTable3') ?>:</td><td><input type="radio" name="secact" value="3" /></td></tr>
					<?php if(Flux::config('SDEnableCreditRewards')):?>
					<tr><td><?php echo Flux::message('SDRespTable7') ?>: <?php echo (int)Flux::config('SDCreditReward') ?></td><td><input type="radio" name="secact" value="7" /></td></tr>
					<?php endif ?>
					<?php if($trow->team<3): ?>
						<tr><td><?php echo Flux::message('SDRespTable4') ?>:</td><td><input type="radio" name="secact" value="4" /></td></tr>
						<input type="hidden" name="curteam" value="<?php echo $trow->team ?>" />
					<?php endif ?>
				<?php endif ?>
				<?php if($staffsess->team>=2 && $trow->status=="Resolved"): ?>
					<tr><td><?php echo Flux::message('SDRespTable5') ?>:</td><td><input type="radio" name="secact" value="5" /></td></tr>
				<?php endif ?>
				<?php if($trow->status=="Resolved" || $trow->status=="Closed"): ?>
					<tr><td><?php echo Flux::message('SDRespTable6') ?>:</td><td><input type="radio" name="secact" value="6" checked="checked" /></td></tr>
				<?php endif ?>
				</table>
			</td>
		</tr>
		<tr>
			<td colspan="2">
			<input type="hidden" name="staff_reply_name" value="<?php echo htmlspecialchars($staffsess->prefered_name, ENT_QUOTES, 'UTF-8') ?>" />
			<input type="hidden" name="curemail" value="<?php echo htmlspecialchars($trow->curemail, ENT_QUOTES, 'UTF-8') ?>" />
			<input type="hidden" name="postreply" value="gogolol" />
			<input type="submit" name="submit" value="Add Reply" /></td>
		</tr>
		</tbody>
	</table>
	</form>
	<?php endif ?>

<?php else: ?>
	<p>
		<?php echo htmlspecialchars(Flux::message('SDHuh')) ?>
	</p>
<?php endif ?>
