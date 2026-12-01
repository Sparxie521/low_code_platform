import { useDispatch, useSelector } from 'react-redux';

import type { AppDispatch, RootState } from './index';

/** 带类型的 hooks：组件里不要直接用 useSelector/useDispatch，免得每处都写泛型 */
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
