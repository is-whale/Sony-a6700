const config = {
  appId: 'com.alphalink.a6700',
  appName: 'AlphaLink 6700',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#0C0D0F',
    allowMixedContent: true, // Needed for local HTTP Sony Wi-Fi Direct camera endpoints (192.168.122.1)
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#0C0D0F',
      showSpinner: false,
    },
  },
};

export default config;
