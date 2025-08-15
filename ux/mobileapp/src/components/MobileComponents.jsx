import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
// import { LinearGradient } from 'expo-linear-gradient'; // Removed for now

// Mobile-specific component implementations that provide the same API as MUI components

export const Box = ({ children, sx = {}, style = {}, className, component, ...props }) => {
  const combinedStyle = {
    ...convertSxToStyle(sx),
    ...style,
  };
  
  if (component === 'button') {
    return (
      <TouchableOpacity style={combinedStyle} {...props}>
        {children}
      </TouchableOpacity>
    );
  }
  
  return (
    <View style={combinedStyle} {...props}>
      {children}
    </View>
  );
};

export const Typography = ({ children, variant = 'body1', sx = {}, style = {}, ...props }) => {
  const textStyle = {
    ...getTypographyStyle(variant),
    ...convertSxToStyle(sx),
    ...style,
  };
  
  return (
    <Text style={textStyle} {...props}>
      {children}
    </Text>
  );
};

export const Button = ({ 
  children, 
  onPress, 
  onClick, 
  disabled = false, 
  variant = 'contained',
  color = 'primary',
  sx = {}, 
  style = {},
  startIcon,
  ...props 
}) => {
  const buttonStyle = {
    ...getButtonStyle(variant, color, disabled),
    ...convertSxToStyle(sx),
    ...style,
  };
  
  const textStyle = getButtonTextStyle(variant, color, disabled);
  
  const handlePress = onPress || onClick;
  
  return (
    <TouchableOpacity 
      style={buttonStyle} 
      onPress={handlePress}
      disabled={disabled}
      {...props}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {startIcon}
        <Text style={textStyle}>{children}</Text>
      </View>
    </TouchableOpacity>
  );
};

export const CircularProgress = ({ size = 24, color = '#1976d2', sx = {}, style = {} }) => {
  const combinedStyle = {
    ...convertSxToStyle(sx),
    ...style,
  };
  
  return (
    <ActivityIndicator 
      size={size > 30 ? 'large' : 'small'} 
      color={color} 
      style={combinedStyle}
    />
  );
};

export const LinearProgress = ({ sx = {}, style = {}, ...props }) => {
  const combinedStyle = {
    height: 4,
    backgroundColor: '#e0e0e0',
    overflow: 'hidden',
    ...convertSxToStyle(sx),
    ...style,
  };
  
  return (
    <View style={combinedStyle}>
      <View
        style={{
          flex: 1,
          backgroundColor: '#1976d2',
        }}
        {...props}
      />
    </View>
  );
};

export const Divider = ({ sx = {}, style = {} }) => {
  const dividerStyle = {
    height: 1,
    backgroundColor: '#e0e0e0',
    ...convertSxToStyle(sx),
    ...style,
  };
  
  return <View style={dividerStyle} />;
};

export const IconButton = ({ 
  children, 
  onPress, 
  onClick, 
  disabled = false, 
  size = 'medium',
  sx = {}, 
  style = {},
  ...props 
}) => {
  const buttonStyle = {
    padding: size === 'small' ? 6 : 8,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: disabled ? 0.5 : 1,
    ...convertSxToStyle(sx),
    ...style,
  };
  
  const handlePress = onPress || onClick;
  
  return (
    <TouchableOpacity 
      style={buttonStyle} 
      onPress={handlePress}
      disabled={disabled}
      {...props}
    >
      {children}
    </TouchableOpacity>
  );
};

// Icons - using placeholder components for now
export const DeleteIcon = ({ sx = {}, fontSize = 'medium', color }) => (
  <Text style={{ ...getIconStyle(fontSize, color), ...convertSxToStyle(sx) }}>🗑️</Text>
);

export const EditIcon = ({ sx = {}, fontSize = 'medium', color }) => (
  <Text style={{ ...getIconStyle(fontSize, color), ...convertSxToStyle(sx) }}>✏️</Text>
);

export const MoreVertIcon = ({ sx = {}, fontSize = 'medium', color }) => (
  <Text style={{ ...getIconStyle(fontSize, color), ...convertSxToStyle(sx) }}>⋮</Text>
);

export const RevisionIcon = ({ sx = {}, fontSize = 'medium', color }) => (
  <Text style={{ ...getIconStyle(fontSize, color), ...convertSxToStyle(sx) }}>🧠</Text>
);

// Menu components
export const Menu = ({ children, open, onClose, anchorEl, ...props }) => {
  if (!open) return null;
  
  return (
    <View style={{
      position: 'absolute',
      top: 40,
      right: 0,
      backgroundColor: 'white',
      borderRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 5,
      minWidth: 140,
      zIndex: 1000,
    }}>
      {children}
    </View>
  );
};

export const MenuItem = ({ children, onClick, onPress, sx = {}, style = {} }) => {
  const itemStyle = {
    padding: 16,
    ...convertSxToStyle(sx),
    ...style,
  };
  
  const handlePress = onPress || onClick;
  
  return (
    <TouchableOpacity style={itemStyle} onPress={handlePress}>
      {typeof children === 'string' ? (
        <Text style={{ fontSize: 16 }}>{children}</Text>
      ) : children}
    </TouchableOpacity>
  );
};

export const Tooltip = ({ title, children }) => {
  // Simple tooltip implementation - just show children
  // Could be enhanced with modal or overlay
  return children;
};

// Helper functions
function convertSxToStyle(sx) {
  if (!sx || typeof sx !== 'object') return {};
  
  const style = {};
  
  // Convert common sx properties to React Native styles
  if (sx.padding !== undefined) style.padding = sx.padding * 8; // MUI uses 8px base
  if (sx.paddingLeft !== undefined) style.paddingLeft = sx.paddingLeft * 8;
  if (sx.paddingRight !== undefined) style.paddingRight = sx.paddingRight * 8;
  if (sx.paddingTop !== undefined) style.paddingTop = sx.paddingTop * 8;
  if (sx.paddingBottom !== undefined) style.paddingBottom = sx.paddingBottom * 8;
  if (sx.margin !== undefined) style.margin = sx.margin * 8;
  if (sx.marginLeft !== undefined) style.marginLeft = sx.marginLeft * 8;
  if (sx.marginRight !== undefined) style.marginRight = sx.marginRight * 8;
  if (sx.marginTop !== undefined) style.marginTop = sx.marginTop * 8;
  if (sx.marginBottom !== undefined) style.marginBottom = sx.marginBottom * 8;
  
  // Direct property mappings
  if (sx.backgroundColor) style.backgroundColor = sx.backgroundColor;
  if (sx.color) style.color = sx.color;
  if (sx.fontSize) style.fontSize = sx.fontSize;
  if (sx.fontWeight) style.fontWeight = sx.fontWeight;
  if (sx.display) style.display = sx.display;
  if (sx.flexDirection) style.flexDirection = sx.flexDirection;
  if (sx.alignItems) style.alignItems = sx.alignItems;
  if (sx.justifyContent) style.justifyContent = sx.justifyContent;
  if (sx.borderRadius) style.borderRadius = sx.borderRadius;
  if (sx.width) style.width = sx.width;
  if (sx.height) style.height = sx.height;
  if (sx.flex) style.flex = sx.flex;
  if (sx.position) style.position = sx.position;
  if (sx.top) style.top = sx.top;
  if (sx.left) style.left = sx.left;
  if (sx.right) style.right = sx.right;
  if (sx.bottom) style.bottom = sx.bottom;
  if (sx.zIndex) style.zIndex = sx.zIndex;
  if (sx.opacity) style.opacity = sx.opacity;
  if (sx.overflow) style.overflow = sx.overflow;
  
  return style;
}

function getTypographyStyle(variant) {
  const styles = {
    h1: { fontSize: 32, fontWeight: 'bold', fontFamily: 'Open Sans' },
    h2: { fontSize: 28, fontWeight: 'bold', fontFamily: 'Open Sans' },
    h3: { fontSize: 24, fontWeight: 'bold', fontFamily: 'Open Sans' },
    h4: { fontSize: 20, fontWeight: 'bold', fontFamily: 'Open Sans' },
    h5: { fontSize: 18, fontWeight: 'bold', fontFamily: 'Open Sans' },
    h6: { fontSize: 16, fontWeight: '600', fontFamily: 'Open Sans' },
    body1: { fontSize: 16, fontFamily: 'Open Sans' },
    body2: { fontSize: 14, fontFamily: 'Open Sans' },
    caption: { fontSize: 12, fontFamily: 'Open Sans' },
  };
  
  return styles[variant] || styles.body1;
}

function getButtonStyle(variant, color, disabled) {
  const baseStyle = {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  };
  
  if (disabled) {
    return {
      ...baseStyle,
      backgroundColor: '#f5f5f5',
      borderColor: '#e0e0e0',
      borderWidth: 1,
    };
  }
  
  if (variant === 'contained') {
    return {
      ...baseStyle,
      backgroundColor: color === 'primary' ? '#1976d2' : '#666',
    };
  }
  
  if (variant === 'outlined') {
    return {
      ...baseStyle,
      backgroundColor: 'transparent',
      borderColor: color === 'primary' ? '#1976d2' : '#666',
      borderWidth: 1,
    };
  }
  
  return {
    ...baseStyle,
    backgroundColor: 'transparent',
  };
}

function getButtonTextStyle(variant, color, disabled) {
  const baseStyle = {
    fontSize: 14,
    fontWeight: '600',
    fontFamily: 'System',
  };
  
  if (disabled) {
    return {
      ...baseStyle,
      color: '#999',
    };
  }
  
  if (variant === 'contained') {
    return {
      ...baseStyle,
      color: 'white',
    };
  }
  
  return {
    ...baseStyle,
    color: color === 'primary' ? '#1976d2' : '#333',
  };
}

function getIconStyle(fontSize, color) {
  const sizes = {
    small: 16,
    medium: 20,
    large: 24,
  };
  
  return {
    fontSize: typeof fontSize === 'string' ? sizes[fontSize] || 20 : fontSize,
    color: color || '#666',
  };
}