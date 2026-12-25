import { useState } from 'react';
import { Button, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import MailOutlineRounded from '@mui/icons-material/MailOutlineRounded';
import CalendarTodayOutlined from '@mui/icons-material/CalendarTodayOutlined';
import ScheduleOutlined from '@mui/icons-material/ScheduleOutlined';
import styles from './GiftCard.module.css';

export default function GiftCardDelivery({ draft, update, policy, accountEmail, senderName }) {
  const { self, scheduled } = draft;
  const [editingName, setEditingName] = useState(false);
  const field = name => ({ value: draft[name], onChange: event => update({ [name]: event.target.value }) });
  return (
    <Stack spacing={2.5}>
      <Stack spacing={2}>
        <Typography variant="h6" component="h2" fontWeight={700}>{self ? 'Your gift card' : 'Send your gift'}</Typography>
        {!self && (
          <TextField required label="Recipient email" type="email" autoComplete="off" {...field('recipientEmail')}
            inputProps={{ maxLength: 254 }} InputProps={{ startAdornment: <InputAdornment position="start">
              <MailOutlineRounded fontSize="small" /></InputAdornment> }} />
        )}
        {accountEmail ? (
          <div className={styles.receipt}>
            <MailOutlineRounded fontSize="small" />
            <div>{self ? 'Gift card and receipt to' : 'Receipt to'} <strong>{accountEmail}</strong></div>
          </div>
        ) : (
          <TextField required label="Your email" type="email" autoComplete="email" {...field('buyerEmail')}
            inputProps={{ maxLength: 254 }} helperText={self ? 'We’ll send your card and receipt here.' : 'For your receipt and delivery updates.'} />
        )}
        {!self && (
          <>
            {!editingName && senderName ? (
              <div className={styles.row}>
                <span>From <strong>{senderName}</strong></span>
                <Button color="inherit" onClick={() => setEditingName(true)}>Edit name</Button>
              </div>
            ) : (
              <TextField label="From (optional)" autoComplete="name" value={senderName} autoFocus={editingName}
                onChange={event => { setEditingName(true); update({ senderName: event.target.value }); }}
                inputProps={{ maxLength: 100 }} />
            )}
            <TextField label="Personal message (optional)" multiline minRows={2} {...field('message')}
              inputProps={{ maxLength: 500 }} placeholder="Write a note to go with your gift…"
              helperText={draft.message.length + ' / 500'} FormHelperTextProps={{ sx: { textAlign: 'right' } }} />
          </>
        )}
      </Stack>
      <fieldset className={styles.options}>
        <legend>When should we send it?</legend>
        <div className={styles.choices}>
          <button type="button" aria-pressed={!scheduled} onClick={() => update({ scheduled: false })}>
            <ScheduleOutlined fontSize="small" />After payment
          </button>
          <button type="button" aria-pressed={scheduled} onClick={() => update({ scheduled: true })}>
            <CalendarTodayOutlined fontSize="small" />Schedule
          </button>
        </div>
      </fieldset>
      {scheduled && (
        <TextField label="Delivery date" required type="date" InputLabelProps={{ shrink: true }} {...field('deliveryDate')}
          inputProps={{ min: policy.minDeliveryDate, max: policy.maxDeliveryDate }}
          helperText="Delivery starts at 9 a.m. IST on your chosen date, once payment is confirmed." />
      )}
    </Stack>
  );
}
