import React, { useState, useCallback } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  Dimensions,
  TouchableOpacity 
} from 'react-native';
import { useMobileAuth } from '../../hooks/useMobilePlatformSimple';
import config from '../../config';

const { width } = Dimensions.get('window');

// Mobile-specific authentication component that reuses auth logic
const MobileAuthContainer = ({ onLoginSuccess }) => {
  const { useGoogleLogin } = useMobileAuth();
  const { googleLogin, isLoginLoading } = useGoogleLogin();
  const [isLoginError, setIsLoginError] = useState(false);

  const handleGoogleLogin = useCallback(async () => {
    try {
      setIsLoginError(false);
      const result = await googleLogin();
      onLoginSuccess?.(result);
    } catch (error) {
      setIsLoginError(true);
      console.error('Login error:', error);
    }
  }, [googleLogin, onLoginSuccess]);

  return (
    <View style={styles.container}>
      {/* Logo Section */}
      <View style={styles.logoContainer}>
        <Text style={styles.appName}>{config.appName}</Text>
        <Text style={styles.tagline}>Your AI-powered learning companion</Text>
      </View>

      {/* Welcome Section */}
      <View style={styles.welcomeContainer}>
        <Text style={styles.welcomeTitle}>Welcome back!</Text>
        <Text style={styles.welcomeSubtitle}>
          Sign in to continue your learning journey
        </Text>
      </View>

      {/* Login Buttons */}
      <View style={styles.buttonContainer}>
        <TouchableOpacity 
          style={[styles.loginButton, isLoginLoading && styles.buttonDisabled]}
          onPress={handleGoogleLogin}
          disabled={isLoginLoading}
        >
          <View style={styles.buttonContent}>
            <Text style={styles.googleIcon}>🎯</Text>
            <Text style={styles.buttonText}>
              {isLoginLoading ? 'Signing in...' : 'Continue with Google'}
            </Text>
          </View>
        </TouchableOpacity>

        {isLoginError && (
          <Text style={styles.errorText}>
            Login failed. Please try again.
          </Text>
        )}
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>
          By signing in, you agree to our Terms of Service and Privacy Policy
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: 'center',
    backgroundColor: '#fafafa',
  },
  logoContainer: {
    alignItems: 'center',
    marginBottom: 48,
  },
  appName: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#1976d2',
    fontFamily: 'System',
    marginBottom: 8,
  },
  tagline: {
    fontSize: 16,
    color: '#666',
    fontFamily: 'System',
    textAlign: 'center',
  },
  welcomeContainer: {
    alignItems: 'center',
    marginBottom: 48,
  },
  welcomeTitle: {
    fontSize: 24,
    fontWeight: '600',
    color: '#333',
    fontFamily: 'System',
    marginBottom: 8,
  },
  welcomeSubtitle: {
    fontSize: 16,
    color: '#666',
    fontFamily: 'System',
    textAlign: 'center',
    lineHeight: 24,
  },
  buttonContainer: {
    marginBottom: 32,
  },
  loginButton: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dadce0',
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleIcon: {
    fontSize: 20,
    marginRight: 12,
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
    fontFamily: 'System',
  },
  errorText: {
    color: '#d32f2f',
    fontSize: 14,
    textAlign: 'center',
    fontFamily: 'System',
    marginTop: 8,
  },
  footer: {
    alignItems: 'center',
  },
  footerText: {
    fontSize: 12,
    color: '#999',
    textAlign: 'center',
    lineHeight: 18,
    fontFamily: 'System',
  },
});

export default MobileAuthContainer;