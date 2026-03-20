// Helper function to generate responsive typography styles
export const getResponsiveTypography = (theme, typographyConfig) => ({
  fontSize: typographyConfig.fontSize,
  ...(typographyConfig.md && {
    [theme.breakpoints.down('md')]: {
      fontSize: typographyConfig.md,
    },
  }),
  ...(typographyConfig.sm && {
    [theme.breakpoints.down('sm')]: {
      fontSize: typographyConfig.sm,
    },
  }),
  ...(typographyConfig.xs && {
    [theme.breakpoints.down('xs')]: {
      fontSize: typographyConfig.xs,
    },
  }),
});

// Helper function to generate responsive spacing
export const getResponsiveSpacing = (theme, spacingConfig) => ({
  ...(spacingConfig.default !== undefined && {
    marginTop: theme.spacing(spacingConfig.default),
  }),
  ...(spacingConfig.md !== undefined && {
    [theme.breakpoints.down('md')]: {
      marginTop: theme.spacing(spacingConfig.md),
    },
  }),
  ...(spacingConfig.sm !== undefined && {
    [theme.breakpoints.down('sm')]: {
      marginTop: theme.spacing(spacingConfig.sm),
    },
  }),
  ...(spacingConfig.xs !== undefined && {
    [theme.breakpoints.down('xs')]: {
      marginTop: theme.spacing(spacingConfig.xs),
    },
  }),
});

// Helper function for responsive button styles
export const getResponsiveButton = (theme, buttonConfig) => ({
  padding: buttonConfig.padding,
  fontSize: buttonConfig.fontSize,
  ...(buttonConfig.responsive?.md && {
    [theme.breakpoints.down('md')]: {
      padding: buttonConfig.responsive.md.padding,
      fontSize: buttonConfig.responsive.md.fontSize,
    },
  }),
  ...(buttonConfig.responsive?.sm && {
    [theme.breakpoints.down('sm')]: {
      padding: buttonConfig.responsive.sm.padding,
      fontSize: buttonConfig.responsive.sm.fontSize,
    },
  }),
  ...(buttonConfig.responsive?.xs && {
    [theme.breakpoints.down('xs')]: {
      padding: buttonConfig.responsive.xs.padding,
      fontSize: buttonConfig.responsive.xs.fontSize,
    },
  }),
});

// Landing Page Design System Variables
export const LANDING_STYLES = {
  // Layout Widths
  MAIN_CONTAINER_WIDTH: '1200px',
  SUBTITLE_CONTENT_WIDTH: '1000px',
  BUTTON_CONTAINER_WIDTH: '400px',
  TABLET_DEMO_WIDTH: '1000px',

  // Responsive Layout Widths
  RESPONSIVE_WIDTHS: {
    md: '90%',    // Tablet
    sm: '95%',    // Mobile landscape
    xs: '100%',   // Mobile portrait
  },

  // Spacing
  SECTION_SPACING: 12, // theme.spacing(12)
  LARGE_BOTTOM_MARGIN: 15, // theme.spacing(15)
  MEDIUM_BOTTOM_MARGIN: 10, // theme.spacing(10)
  SMALL_BOTTOM_MARGIN: 6, // theme.spacing(6)
  TITLE_BOTTOM_MARGIN: 3, // theme.spacing(3)
  HEADER_TOP_MARGIN: 8, // theme.spacing(8)

  // Responsive Spacing
  RESPONSIVE_SPACING: {
    SECTION_SPACING: {
      default: 12,
      md: 8,   // Tablet
      sm: 6,   // Mobile landscape
      xs: 4,   // Mobile portrait
    },
    HEADER_TOP_MARGIN: {
      default: 8,
      md: 6,
      sm: 4,
      xs: 3,
    },
    LARGE_BOTTOM_MARGIN: {
      default: 15,
      md: 10,
      sm: 8,
      xs: 6,
    },
    HEADER_PADDING: {
      default: { vertical: 2, horizontal: 4 },
      md: { vertical: 1.5, horizontal: 3 },
      sm: { vertical: 1, horizontal: 2 },
      xs: { vertical: 1, horizontal: 1.5 },
    }
  },

  // Button Specifications
  BUTTON: {
    backgroundColor: '#fff',
    color: '#1f1f1f',
    border: '1px solid #dadce0',
    borderRadius: '8px',
    padding: '12px 24px',
    fontSize: '14px',
    fontWeight: '500',
    textTransform: 'none',
    minWidth: '280px',
    height: '48px',
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.1)',
    transition: 'all 0.2s ease-in-out',
    hover: {
      backgroundColor: '#f8f9fa',
      border: '1px solid #c4c7c5',
      boxShadow: '0 2px 6px rgba(0, 0, 0, 0.15)',
      transform: 'translateY(-1px)',
    },
    focus: {
      backgroundColor: '#f8f9fa',
      outline: 'none',
      boxShadow: '0 0 0 2px rgba(251, 167, 59, 0.25)',
    },
    active: {
      transform: 'translateY(0)',
      boxShadow: '0 1px 2px rgba(0, 0, 0, 0.1)',
    }
  },

  // Header Styles
  HEADER: {
    PRIMARY_BUTTON: {
      backgroundColor: 'primary.main', // Will use theme primary color
      color: '#fff',
      padding: '12px 32px',
      fontSize: '1.125rem',
      fontWeight: 500,
      textTransform: 'none',
      borderRadius: '8px',
      hover: {
        backgroundColor: 'primary.dark',
      },
      // Responsive sizes
      responsive: {
        md: {
          padding: '10px 24px',
          fontSize: '1rem',
        },
        sm: {
          padding: '8px 20px',
          fontSize: '0.95rem',
        },
        xs: {
          padding: '8px 16px',
          fontSize: '0.9rem',
        }
      }
    },
    LOGO: {
      fontSize: '2.2rem',
      // Responsive sizes
      md: '1.85rem',
      sm: '1.65rem',
      xs: '1.25rem',
    }
  },

  // Colors
  COLORS: {
    HEADING_TEXT: '#333',
    SUBTITLE_TEXT: '#666',
    PRIMARY: 'primary.main', // Orange primary color
  },

  // Typography
  TYPOGRAPHY: {
    HEADING: {
      fontSize: '4rem',
      fontWeight: 600,
      color: '#333',
      lineHeight: 1.2,
      // Responsive sizes
      md: '3rem',     // Tablet
      sm: '2.5rem',   // Mobile landscape
      xs: '2rem',     // Mobile portrait
    },
    SUBTITLE: {
      fontSize: '1.5rem',
      color: '#666',
      lineHeight: 1.6,
      // Responsive sizes
      md: '1.25rem',  // Tablet
      sm: '1.125rem', // Mobile landscape
      xs: '1rem',     // Mobile portrait
    }
  },

  // Tablet Demo
  TABLET_DEMO: {
    width: '1000px',
    height: '600px',
    border: '8px solid #000',
    borderRadius: '20px',
    boxShadow: '0 8px 32px rgba(0, 0, 0, 0.3)',
    // Responsive sizes
    responsive: {
      md: {
        width: '90%',
        height: '500px',
        border: '6px solid #000',
      },
      sm: {
        width: '95%',
        height: '400px',
        border: '4px solid #000',
        borderRadius: '16px',
      },
      xs: {
        width: '100%',
        height: '300px',
        border: '3px solid #000',
        borderRadius: '12px',
      }
    }
  }
};