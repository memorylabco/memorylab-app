import React from 'react';
import { Box, Typography, Divider } from '@mui/material';

export const meta = {
  href: '/docs/revision-reminders',
  section: 'Revise',
  order: 5,
  label: 'Reminders',
  description: 'Set up daily email reminders so you never miss a revision session.',
};

const RevisionRemindersDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Reminders
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Memory Lab can send you a daily email when you have notes due for review. Click the link
      in the email to jump straight into your session without opening the app first.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Setting up reminders
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Go to <strong>Settings → Revision Preferences</strong> to configure your reminders.
    </Typography>

    <Typography variant="h3" gutterBottom>
      Enable or disable
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
      Select <em>"Remind me for my revisions"</em> to turn reminders on, or{' '}
      <em>"Do not remind me"</em> to turn them off. Reminders are enabled by default.
    </Typography>

    <Typography variant="h3" gutterBottom>
      Choosing a time
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      When reminders are enabled, two fields appear:
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1.5 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Timezone</strong> - select your local timezone so the reminder arrives at the
        right time for you.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Daily Reminder Time</strong> - pick the hour of day you'd like to receive the
        email.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      What the email contains
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1.5 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        A count of how many notes are ready to review that day.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        A short preview of a few of those notes so you know what's coming up.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        A <strong>Start Revision</strong> button that takes you straight into your session.
      </Typography>
    </Box>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      On days when you have nothing due, no email is sent.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Pick a time when you consistently have a few minutes free. Morning coffee or a lunch
        break both work well.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        If you travel across timezones for an extended period, update your timezone in Settings
        so the reminder keeps arriving at the right local time.
      </Typography>
    </Box>
  </Box>
);

export default RevisionRemindersDoc;
