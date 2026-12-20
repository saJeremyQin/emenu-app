import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { signIn } from 'aws-amplify/auth';
import { THEME } from '../config/theme';
import { APP_ENV } from '../config/aws-config';

type LoginScreenProps = NativeStackScreenProps<any, 'Auth'>;

const LoginScreen: React.FC<LoginScreenProps> = ({ navigation }) => {
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [dimensions, setDimensions] = useState(Dimensions.get('window'));

  const isLandscape = dimensions.width > dimensions.height;
  const isTablet = dimensions.width > 600;

  useEffect(() => {
    const subscription = Dimensions.addEventListener('change', ({ window }) => {
      setDimensions(window);
    });

    return () => subscription?.remove();
  }, []);

  const handleLogin = async (): Promise<void> => {
    if (!email || !password) {
      Alert.alert('Error', 'Please enter email and password');
      return;
    }

    setLoading(true);
    try {
      await signIn({ username: email, password });
      // Navigation will be handled by App.tsx auth state check
    } catch (error) {
      console.error('Login error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Invalid email or password, please try again';
      Alert.alert('Login Failed', errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: THEME.colors.darkBg }]}>
      {/* Logo/Title */}
      <View style={styles.logoSection}>
        <Text style={styles.title}>eMenu</Text>
        <Text style={styles.subtitle}>Waiter App</Text>
        {APP_ENV === 'dev' && <Text style={styles.envBadge}>DEV</Text>}
      </View>

      {/* Login Form */}
      <View style={styles.formContainer}>
        <TextInput
          style={[styles.input, { borderColor: THEME.colors.borderColor }]}
          placeholder="Email"
          placeholderTextColor={THEME.colors.textSecondary}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
        />

        <View style={[styles.passwordContainer, { borderColor: THEME.colors.borderColor }]}>
          <TextInput
            style={styles.passwordInput}
            placeholder="Password"
            placeholderTextColor={THEME.colors.textSecondary}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            textContentType="none"
            autoCorrect={false}
            editable={!loading}
          />
          <TouchableOpacity
            style={styles.eyeIcon}
            onPress={() => setShowPassword(!showPassword)}
          >
            <Text style={styles.eyeText}>{showPassword ? '👁️' : '👁️‍🗨️'}</Text>
          </TouchableOpacity>
        </View>

        {/* Sign In Button */}
        <TouchableOpacity
          style={[styles.button, loading && styles.buttonDisabled, { backgroundColor: THEME.colors.accent }]}
          onPress={handleLogin}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>Sign In</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: THEME.spacing.lg,
  },
  logoSection: {
    marginBottom: THEME.spacing['3xl'],
    alignItems: 'center',
  },
  title: {
    fontSize: THEME.typography.sizes['4xl'],
    fontWeight: '700',
    color: THEME.colors.textPrimary,
    marginBottom: THEME.spacing.sm,
  },
  subtitle: {
    fontSize: THEME.typography.sizes.lg,
    color: THEME.colors.textSecondary,
  },
  envBadge: {
    marginTop: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: THEME.colors.warning,
    color: '#000',
    fontSize: THEME.typography.sizes.xs,
    fontWeight: '700',
    overflow: 'hidden',
  },
  formContainer: {
    width: '100%',
    maxWidth: 500,
    gap: THEME.spacing.md,
  },
  input: {
    backgroundColor: THEME.colors.cardBg,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.md,
    fontSize: THEME.typography.sizes.base,
    borderWidth: 1,
    borderColor: THEME.colors.borderColor,
    color: THEME.colors.textPrimary,
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.cardBg,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.borderColor,
  },
  passwordInput: {
    flex: 1,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    fontSize: THEME.typography.sizes.base,
    color: THEME.colors.textPrimary,
  },
  eyeIcon: {
    paddingHorizontal: THEME.spacing.lg,
  },
  eyeText: {
    fontSize: THEME.typography.sizes.xl,
  },
  button: {
    paddingVertical: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    alignItems: 'center',
    marginTop: THEME.spacing.md,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: THEME.colors.textPrimary,
    fontSize: THEME.typography.sizes.base,
    fontWeight: '600',
  },
});

export default LoginScreen;
