/*
 * radarSlice.js —— Redux 里存放“当前雷达帧”的最小切片
 * onmessage 里 dispatch(setData(frame)),组件用 useSelector(s => s.data) 读取。
 */
import { configureStore, createSlice } from '@reduxjs/toolkit';

// 后端广播来的一帧: { _: [mapData, players, vehicles, itemGroups, packages] }
const radarSlice = createSlice({
  name: 'data',
  initialState: { data: null },
  reducers: {
    setData: (state, action) => {
      state.data = action.payload; // payload = { _: [...] }
    },
  },
});

export const { setData } = radarSlice.actions;

export const store = configureStore({
  reducer: { data: radarSlice.reducer },
  // 帧里是普通数组/对象,关闭序列化检查省开销
  middleware: (getDefault) => getDefault({ serializableCheck: false }),
});
