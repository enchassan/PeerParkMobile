import { io } from 'socket.io-client';
import api from './api';
import { storage } from './storage';

let socket = null;

export const connectSocket = async () => {
  const token = await storage.getItem('userToken');
  if (!token) return null;

  if (socket?.connected) return socket;

  const socketUrl = (
    api.defaults.baseURL || 'http://localhost:5000/api'
  ).replace(/\/api\/?$/, '');

  socket = io(socketUrl, {
    auth: { token },
    transports: ['websocket'],
    reconnection: true,
  });

  return socket;
};

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};
