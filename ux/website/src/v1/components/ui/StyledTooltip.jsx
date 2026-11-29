import React from 'react';
import { Tooltip } from '@mui/material';

/**
 * Styled Tooltip component with consistent default styling
 * Wraps MUI Tooltip with standardized fontSize and padding
 */
const StyledTooltip = ({
  children,
  title,
  placement = "top",
  padding = '8px 12px',
  ...props
}) => {
  return (
    <Tooltip
      title={title}
      placement={placement}
      componentsProps={{
        tooltip: {
          sx: {
            fontSize: (theme) => theme.typography.body2.fontSize,
            padding,
          }
        }
      }}
      {...props}
    >
      {children}
    </Tooltip>
  );
};
export default StyledTooltip;