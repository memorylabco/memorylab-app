import React from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  Divider,
  IconButton,
  useMediaQuery,
  useTheme
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';

/**
 * BaseModal - Base modal component for pages
 *
 * @param {Object} props
 * @param {Boolean} props.open - Whether modal is open
 * @param {Function} props.onClose - Callback when modal closes
 * @param {String} props.title - Modal title
 * @param {React.ReactNode} props.children - Modal content
 * @param {Array} props.actions - Array of action button configs
 */
const BaseModal = ({
  open = false,
  onClose,
  onGoBack,
  title,
  children,
  actions = []
}) => {
  const theme = useTheme();
  const isSmallScreen = useMediaQuery(theme.breakpoints.down('sm'));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      fullScreen={isSmallScreen}
      disableEnforceFocus
      PaperProps={{
        sx: {
          position: 'relative',
          backgroundColor: '#f8f9fa',
          borderRadius: isSmallScreen ? 0 : '20px',
          paddingY: 2,
          boxShadow: isSmallScreen ? 'none' : '0 12px 20px rgba(0, 0, 0, 0.2)',
        }
      }}
    >
      {/* Back button */}
      {onGoBack && (
        <IconButton
          onClick={onGoBack}
          sx={{
            position: 'absolute',
            right: 52,
            top: 12,
            color: 'text.secondary',
            '&:hover': { color: 'text.primary' },
          }}
        >
          <ArrowBackOutlinedIcon />
        </IconButton>
      )}

      {/* Close button */}
      {onClose && (
        <IconButton
          onClick={onClose}
          sx={{
            position: 'absolute',
            right: 12,
            top: 12,
            color: 'text.secondary',
            '&:hover': {
              color: 'text.primary',
            }
          }}
        >
          <CloseIcon />
        </IconButton>
      )}

      {title && (
        <DialogTitle>
          <Typography component="div" variant="h2" sx={{ color: 'text.primary', paddingX: 2 }}>
            {title}
          </Typography>
        </DialogTitle>
      )}
      <DialogContent sx={{ padding: 0, height: '100%' }}>
        <Box sx={{
          position: 'relative',
          width: '100%',
          height: '100%',
          //border: '1px solid rgba(0, 0, 0, 0.23)',
          borderRadius: '20px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          p: 1
        }}>
          {children}
        </Box>
      </DialogContent>
      {actions.length > 0 && (
        <DialogActions>
          {actions.map((action, index) => (
            <Button
              key={index}
              onClick={action.onClick}
              variant={action.variant || 'text'}
              disabled={action.disabled || false}
              color={action.color || 'primary'}
              size={action.size || 'medium'}
              sx={action.sx}
            >
              {action.label}
            </Button>
          ))}
        </DialogActions>
      )}
    </Dialog>
  );
};

export default BaseModal;
