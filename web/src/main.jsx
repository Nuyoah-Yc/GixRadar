import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { ConfigProvider, theme } from 'antd';
import { store } from './radarSlice';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <Provider store={store}>
    <ConfigProvider
      theme={{ algorithm: theme.darkAlgorithm, token: { colorPrimary: '#1677ff' } }}
    >
      <App />
    </ConfigProvider>
  </Provider>,
);
