import React, { createContext, useContext } from 'react';

// Minimal theme configuration
const theme = {
  colors: {
    primary: 'rgb(251, 167, 59)', // Matches web app PRIMARY_COLOR
    background: '#fafafa',
    cardBackground: '#f8f9fa',
    cardBorder: '#e3f2fd',
    text: '#333',
    textSecondary: '#666',
  },
};

const ThemeContext = createContext(theme);

export const ThemeProvider = ({ children }) => {
  return (
    <ThemeContext.Provider value={theme}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

export default theme;
