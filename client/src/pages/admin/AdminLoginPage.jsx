import React, { useState } from 'react';

import { Box, Typography, TextField, Button, Alert, useTheme, IconButton, InputAdornment, CircularProgress, Checkbox, FormControlLabel } from '@mui/material';
import EmailOutlined from '@mui/icons-material/EmailOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { useNavigate, useLocation, Navigate, Link as RouterLink } from 'react-router-dom';

import { useAuth } from '../../hooks/useAuth';
import { getFirstAccessibleAdminPath } from '../../utils/permissions';
import { validateEmail, validateRequired } from '../../utils/authValidation';
import { getApiErrorMessage } from '../../utils/apiErrors';
import EmailMfaStep from '../../components/auth/EmailMfaStep';
import AuthPageShell from '../../components/storefront/AuthPageShell';
import MfaEnrollmentStep from '../../components/auth/MfaEnrollmentStep';

const AdminLoginPage = () => {
  const theme = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const { login, verifyTwoFactor, finalizeAuthenticatedSession, isAuthenticated, user } = useAuth();
  
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(false);

  // 2FA state
  const [twoFactorStep, setTwoFactorStep] = useState(false);
  const [emailChallenge, setEmailChallenge] = useState('');
  const [emailStep, setEmailStep] = useState(false);
  const [tempToken, setTempToken] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [enrollmentToken, setEnrollmentToken] = useState('');

  // If already logged in and has admin access, redirect them directly to the admin area
  if (isAuthenticated) {
    const adminEntryPath = getFirstAccessibleAdminPath(user);
    if (adminEntryPath) {
      return <Navigate to={adminEntryPath} replace />;
    }
  }

  const validateForm = (values) => ({
    email: validateEmail(values.email),
    password: validateRequired(values.password, 'Password'),
  });

  const handleChange = (e) => {
    const nextFormData = { ...formData, [e.target.name]: e.target.value };
    setFormData(nextFormData);
    setFieldErrors(validateForm(nextFormData));
  };

  const inputSx = {
    mb: 2.25,
    '& .MuiOutlinedInput-root': {
      height: 48,
      borderRadius: '8px',
      bgcolor: '#fff',
      '& fieldset': { borderColor: 'rgba(100, 116, 139, 0.24)' },
      '&:hover fieldset': { borderColor: 'rgba(15, 118, 110, 0.42)' },
      '&.Mui-focused fieldset': { borderColor: theme.palette.primary.main, borderWidth: 1 },
    },
    '& .MuiInputBase-input': { fontSize: 14 },
  };

  const fieldLabelSx = {
    display: 'block',
    mb: 0.75,
    color: '#334155',
    fontWeight: 700,
    fontSize: 13,
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = validateForm(formData);
    setFieldErrors(nextErrors);
    setError('');

    if (Object.values(nextErrors).some(Boolean)) {
      return;
    }

    setLoading(true);

    try {
      const data = await login(formData.email, formData.password, rememberDevice);

      if (data.requiresMfaEnrollment) {
        setEnrollmentToken(data.enrollmentToken);
        setLoading(false);
        return;
      }

      // Handle 2FA requirement
      if (data.requiresTwoFactor) {
        setTwoFactorStep(true);
        setTempToken(data.tempToken);
        setEmailChallenge(data.emailChallenge || '');
        setLoading(false);
        return;
      }
      
      // Enforce strict admin bounds
      const loggedUser = data.user;
      const adminEntryPath = getFirstAccessibleAdminPath(loggedUser);
      
      if (!adminEntryPath) {
        setError('Unauthorized: You do not have admin access.');
        setLoading(false);
        return;
      }

      const fromPath = location.state?.from?.pathname;
      const target = (fromPath && fromPath.startsWith('/admin')) ? fromPath : adminEntryPath;
      navigate(target, { replace: true });

    } catch (err) {
      setError(getApiErrorMessage(err, 'Login failed. Please verify credentials.'));
    } finally {
      setLoading(false);
    }
  };

  const handleTwoFactorSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await verifyTwoFactor(tempToken, totpCode);
      const loggedUser = data.user;
      const adminEntryPath = getFirstAccessibleAdminPath(loggedUser);
      if (!adminEntryPath) {
        setError('Unauthorized: You do not have admin access.');
        setLoading(false);
        return;
      }
      const fromPath = location.state?.from?.pathname;
      const target = (fromPath && fromPath.startsWith('/admin')) ? fromPath : adminEntryPath;
      navigate(target, { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Invalid 2FA code.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthPageShell type="admin" fullHeight>
        {location.state?.mfaEnrollmentRequired && !enrollmentToken && (
          <Alert severity="info" sx={{ mb: 2 }}>Sign in here to set up your staff authenticator.</Alert>
        )}
        {location.state?.sessionExpired && !twoFactorStep && (
          <Alert severity="info" sx={{ mb: 3 }}>Your admin session expired. Sign in again to continue.</Alert>
        )}
        {error && (
          <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>
        )}

        {enrollmentToken ? (
          <MfaEnrollmentStep
            enrollmentToken={enrollmentToken}
            onComplete={async () => {
              const signedInUser = await finalizeAuthenticatedSession();
              const adminPath = getFirstAccessibleAdminPath(signedInUser);
              if (!adminPath) throw new Error('Your account does not have admin access.');
              const fromPath = location.state?.from?.pathname;
              navigate(fromPath?.startsWith('/admin') ? fromPath : adminPath, { replace: true });
            }}
            onBack={() => { setEnrollmentToken(''); setFormData(current => ({ ...current, password: '' })); setError(''); }}
          />
        ) : emailStep ? (
          <EmailMfaStep challenge={emailChallenge} onBack={() => setEmailStep(false)} onComplete={async () => {
            const signedInUser = await finalizeAuthenticatedSession();
            const adminPath = getFirstAccessibleAdminPath(signedInUser);
            if (!adminPath) throw new Error('Your account does not have admin access.');
            const fromPath = location.state?.from?.pathname;
            navigate(fromPath?.startsWith('/admin') ? fromPath : adminPath, { replace: true });
          }} />
        ) : twoFactorStep ? (
          <Box component="form" onSubmit={handleTwoFactorSubmit}>
            <Typography sx={{ mb: 2, fontSize: 14, color: '#475569' }}>
              {useBackupCode ? 'Enter a backup code. New codes contain 32 characters; existing 8-character codes still work.' : 'Enter the 6-digit code from your authenticator app.'}
            </Typography>
            <TextField
              fullWidth
              autoFocus
              placeholder={useBackupCode ? 'Enter your backup code' : '000000'}
              value={totpCode}
              onChange={(e) => {
                if (useBackupCode) setTotpCode(e.target.value.replace(/[^a-f0-9]/gi, '').toLowerCase().slice(0, 32));
                else setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
              }}
              inputProps={{ maxLength: useBackupCode ? 32 : 6, autoComplete: 'one-time-code' }}
              sx={inputSx}
            />
            <Button
              fullWidth type="submit" variant="contained" size="large"
              sx={{ mt: 1, mb: 1, py: 1.45, borderRadius: '8px', fontWeight: 800 }}
              disabled={loading || (useBackupCode ? ![8, 32].includes(totpCode.length) : totpCode.length !== 6)}
            >
              {loading ? <CircularProgress size={18} color="inherit" /> : 'Verify'}
            </Button>
            <Button
              fullWidth variant="text" size="small"
              onClick={() => { setUseBackupCode(!useBackupCode); setTotpCode(''); }}
              sx={{ mb: 2, textTransform: 'none' }}
            >
              {useBackupCode ? 'Use authenticator code instead' : 'Lost your device? Use a backup code'}
            </Button>
            {emailChallenge && (
              <Button type="button" fullWidth disabled={loading} onClick={() => { setError(''); setEmailStep(true); }}>
                Use an email code
              </Button>
            )}
            {emailChallenge && (
              <Button type="button" fullWidth disabled={loading} onClick={() => {
                setTwoFactorStep(false);
                setTempToken('');
                setEmailChallenge('');
                setTotpCode('');
                setUseBackupCode(false);
                setError('');
                setFormData(current => ({ ...current, password: '' }));
              }}>
                Back to sign in
              </Button>
            )}
          </Box>
        ) : (
        <Box component="form" onSubmit={handleSubmit}>
          <Typography component="label" htmlFor="admin-login-email" sx={fieldLabelSx}>
            Email Address
          </Typography>
          <TextField
            id="admin-login-email"
            fullWidth
            name="email"
            type="email"
            placeholder="Enter your email"
            value={formData.email}
            onChange={handleChange}
            error={Boolean(fieldErrors.email)}
            helperText={fieldErrors.email}
            required
            autoComplete="email"
            sx={inputSx}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <EmailOutlined fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
          <Typography component="label" htmlFor="admin-login-password" sx={fieldLabelSx}>
            Password
          </Typography>
          <TextField
            id="admin-login-password"
            fullWidth
            name="password"
            type={showPassword ? 'text' : 'password'}

            placeholder="Enter your password"


            value={formData.password}
            onChange={handleChange}
            error={Boolean(fieldErrors.password)}
            helperText={fieldErrors.password}
            required
            autoComplete="current-password"

            sx={inputSx}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <LockOutlined fontSize="small" />
                </InputAdornment>
              ),
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    edge="end"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    onMouseDown={(e) => e.preventDefault()}
                  >
                    {showPassword ? <VisibilityOff /> : <Visibility />}
                  </IconButton>
                </InputAdornment>
              ),
            }}
          />

          <FormControlLabel control={<Checkbox checked={rememberDevice} onChange={event => setRememberDevice(event.target.checked)} />} label="Remember this device for 30 days" />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            Device recognition does not keep admin access open. Sign in again after 30 minutes idle or 12 hours; required MFA still applies.
          </Typography>
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 1 }}>
            <Typography variant="body2" component={RouterLink} to="/admin/forgot-password" sx={{ textDecoration: 'none', color: theme.palette.primary.main }}>
              Forgot password?
            </Typography>
          </Box>
          
          <Button
            fullWidth
            type="submit"
            variant="contained"
            size="large"
            sx={{ mt: 2.5, mb: 2, py: 1.45, borderRadius: '8px', fontWeight: 800 }}
            disabled={loading}
          >
            {loading ? <><CircularProgress size={18} color="inherit" sx={{ mr: 1 }} /> Authenticating…</> : 'Sign In'}
          </Button>
          
          <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
            <Typography variant="caption" color="text.secondary">
              Secure area intended for authorized personnel only.
            </Typography>
          </Box>
        </Box>
        )}
    </AuthPageShell>
  );
};

export default AdminLoginPage;
