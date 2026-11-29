import React from 'react';
import { Snackbar, Alert } from '@mui/material';

/**
 * SnackbarNotification - Reusable notification component
 *
 * @param {Object} props
 * @param {Boolean} props.open - Whether snackbar is open
 * @param {String} props.message - Message to display
 * @param {String} props.severity - Severity level: 'success', 'error', 'warning', 'info'
 * @param {Function} props.onClose - Callback when snackbar closes
 * @param {Number} props.autoHideDuration - Auto hide duration in ms (default: 3000)
 */
const SnackbarNotification = ({
  open,
  message,
  severity = 'success',
  onClose,
  autoHideDuration = 3000
}) => {

  if (!Snackbar || !Alert) return null;

  return (
    <Snackbar
      open={open}
      autoHideDuration={autoHideDuration}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    >
      <Alert
        onClose={onClose}
        severity={severity}
        variant="filled"
        sx={{ width: '100%' }}
      >
        {message}
      </Alert>
    </Snackbar>
  );
};

export default SnackbarNotification;
