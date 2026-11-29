import React from 'react';
import {
  Box,
  List,
  ListItem,
  ListItemButton,
  Typography,
  Popover
} from '@mui/material';

/**
 * DetailedDropdownMenuView - Dropdown menu with icon, title, and subtitle for each item
 * Used for more descriptive menu options
 *
 * @param {Object} props
 * @param {Boolean} props.open - Whether menu is open
 * @param {HTMLElement} props.anchorEl - Anchor element for positioning
 * @param {Function} props.onClose - Callback when menu closes
 * @param {Array} props.items - Array of menu items with { id, title, subtitle, icon, onClick, disabled }
 * @param {Number} props.minWidth - Minimum width of menu (default: 280)
 * @param {Number} props.maxHeight - Maximum height of menu (default: 400)
 * @param {Object} props.anchorOrigin - Anchor origin for positioning
 * @param {Object} props.transformOrigin - Transform origin for positioning
 */
const DetailedDropdownMenuView = ({
  open,
  anchorEl,
  onClose,
  items = [],
  minWidth = 280,
  maxHeight = 400,
  anchorOrigin = { vertical: 'bottom', horizontal: 'center' },
  transformOrigin = { vertical: 'top', horizontal: 'center' }
}) => {

  if (!Popover || !Box) return null;

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      disableAutoFocus
      disableEnforceFocus
      disableRestoreFocus
      anchorOrigin={anchorOrigin}
      transformOrigin={transformOrigin}
      slotProps={{
        paper: {
          sx: {
            minWidth: minWidth,
            maxHeight: maxHeight,
            overflow: 'auto',
            boxShadow: 3,
            border: '1px solid',
            borderColor: 'divider'
          }
        }
      }}
    >
      {List && (
        <List dense sx={{ py: 1 }}>
          {items.map((item, index) => (
            <ListItem key={item.id || index} disablePadding>
              <ListItemButton
                disabled={item.disabled || false}
                onClick={() => {
                  if (item.onClick && !item.disabled) {
                    item.onClick(item);
                  }
                  onClose();
                }}
                sx={{
                  py: 1.5,
                  px: 2,
                  '&:hover': {
                    backgroundColor: 'action.hover'
                  }
                }}
              >
                <Box sx={{ display: 'flex', gap: 2, width: '100%' }}>
                  {/* Icon */}
                  {item.icon && (
                    <Box sx={{
                      fontSize: '1.5rem',
                      color: 'primary.main',
                      display: 'flex',
                      alignItems: 'flex-start',
                      pt: 0.25
                    }}>
                      {item.icon}
                    </Box>
                  )}

                  {/* Text content */}
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    {Typography && (
                      <>
                        <Typography
                          variant="body1"
                          sx={{
                            fontWeight: 500,
                            color: 'text.primary',
                            mb: 0.25
                          }}
                        >
                          {item.title}
                        </Typography>
                        {item.subtitle && (
                          <Typography
                            variant="body2"
                            sx={{
                              color: 'text.secondary',
                              display: 'block',
                              lineHeight: 1.4,
                              fontSize: '0.8125rem'
                            }}
                          >
                            {item.subtitle}
                          </Typography>
                        )}
                      </>
                    )}
                  </Box>
                </Box>
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      )}
    </Popover>
  );
};

export default DetailedDropdownMenuView;
