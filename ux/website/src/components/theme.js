import { createTheme } from '@mui/material/styles';

const theme = createTheme({
  palette: {
    primary: {
      main: 'rgb(251, 167, 59)', // Your orange color
      light: 'rgb(252, 186, 102)',
      lighter: 'rgb(254, 215, 170)', // Even lighter orange
      dark: 'rgb(229, 141, 27)',
      contrastText: '#fff',
    },
    success: {
      main: '#66bb6a', // Green color for success messages
      light: '#81c784',
      dark: '#4caf50',
      contrastText: '#fff',
    },
    error: {
      main: '#EF4444', // Red color for errors/warnings
      light: '#FCA5A5',
      dark: '#DC2626',
      contrastText: '#fff',
    },
    warning: {
      main: '#F59E0B', // Orange color for warnings
      light: '#FCD34D',
      dark: '#D97706',
      contrastText: '#fff',
    },
  },
  typography: {
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
    fontWeightRegular: 400,
    h1: {
      fontWeight: 600,
      lineHeight: 1.3,
      fontSize: '1.75rem',  // Use desktop size as default
    },
    h2: {
      fontWeight: 600,
      fontSize: '1.5rem',
      lineHeight: 1.3,
    },
    h3: {
      fontWeight: 500,
      fontSize: '1.25rem',
      lineHeight: 1.3,
    },
    h4: {
      fontSize: '1rem',
      fontWeight: 500,
    },
    h5: {
      fontSize: '0.875rem',
      fontWeight: 400,
    },
    h6: {
      fontWeight: 400,
    },
    title1: {
      fontWeight: 900,
      fontSize: '2.25rem',
      lineHeight: 1.2,
    },
    title2: {
      fontWeight: 600,
      fontSize: '2.15rem',
      lineHeight: 1.7,
    },
    title3: {
      fontWeight: 400,
      fontSize: '2.15rem',
      lineHeight: 1.8
    },
    subtitle1: {
      fontWeight: 900,
      fontSize: '1.25rem',
      lineHeight: 1.2,
    },
    caption1: {
      fontSize: '0.7rem',
    },
    body1: {
      fontWeight: 400,
      lineHeight: 1.7,
      fontSize: '1rem',
    },
    body2: {
      fontSize: '0.875rem',
      fontWeight: 400,
    },
    button: {
      fontWeight: 400,
    },
  },
  breakpoints: {
    values: {
      xs: 0,
      sm: 600,
      md: 900,
      lg: 1200,
      xl: 1536,
    },
  },
  custom: {
    contentMaxWidth: 1200,
  },
});

export default theme;