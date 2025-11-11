import React from 'react';
import { View, StyleSheet } from 'react-native';

/**
 * Card - A reusable card container component
 * Styled to match the web app's BaseNodeView with light grey border and background
 *
 * @param {Object} props
 * @param {React.ReactNode} props.children - Content to display inside the card
 * @param {Object} props.style - Additional styles to apply to the card
 */
const Card = ({ children, style }) => {
  return (
    <View style={[styles.card, style]}>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: '#e3f2fd', // Light blue border (matches web app)
    backgroundColor: '#f8f9fa', // Light grey background (matches web app)
    borderRadius: 8,
    padding: 16,
    margin: 8,
    // Shadow for iOS
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    // Shadow for Android
    elevation: 1,
  },
});

export default Card;
