import React, { useEffect, useState } from 'react';
import { Layout, Button, Space } from 'antd';
import {
  UndoOutlined, RedoOutlined, ClearOutlined, EyeOutlined, SaveOutlined,
} from '@ant-design/icons';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../store';
import { clearCanvas, undo, redo, copyField, pasteField } from '../store/designerSlice';
import { PreviewPanel } from './PreviewPanel';

const { Header } = Layout;

export const Toolbar: React.FC = () => {
  const dispatch = useDispatch();
  const { fields, selectedId } = useSelector((s: RootState) => s.designer);
  const [previewVisible, setPreviewVisible] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        dispatch(undo());
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        dispatch(redo());
      }
      
      // Ctrl+C 复制
      if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
        if (selectedId) {
          e.preventDefault();
          dispatch(copyField(selectedId));
        }
      }

      // Ctrl+V 粘贴
      if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
        e.preventDefault();
        dispatch(pasteField());
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [dispatch, selectedId]);

  const validateDSL = () => {
    const names = new Set();
    for (const f of fields) {
      if (!f.name) { alert(`校验失败：字段 "${f.label}" 的 name 不能为空`); return false; }
      if (names.has(f.name)) { alert(`校验失败：字段名 "${f.name}" 重复`); return false; }
      names.add(f.name);
    }
    return true;
  };

  const handleExport = () => {
    if (!validateDSL()) return;
    const dsl = {
      id: `form_${Date.now()}`,
      version: 1,
      title: '低代码表单',
      layout: { labelWidth: 100, columns: 1 },
      fields,
    };
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(dsl, null, 2));
    const a = document.createElement('a');
    a.setAttribute('href', dataStr);
    a.setAttribute('download', 'form_schema.json');
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <Header style={{
      background: '#fff', display: 'flex', justifyContent: 'space-between',
      alignItems: 'center', padding: '0 24px', borderBottom: '1px solid #f0f0f0',
    }}>
      <div style={{ fontSize: 18, fontWeight: 'bold' }}>低代码表单设计器 (宗美旭)</div>
      <Space>
        <Button icon={<UndoOutlined />} onClick={() => dispatch(undo())}>撤销</Button>
        <Button icon={<RedoOutlined />} onClick={() => dispatch(redo())}>重做</Button>
        <Button icon={<ClearOutlined />} danger onClick={() => { if (confirm('确定清空画布吗？')) dispatch(clearCanvas()); }}>清空</Button>
        <Button icon={<EyeOutlined />} type="dashed" onClick={() => setPreviewVisible(true)}>预览</Button>
        <Button icon={<SaveOutlined />} type="primary" onClick={handleExport}>保存 / 导出JSON</Button>
      </Space>
      <PreviewPanel visible={previewVisible} onClose={() => setPreviewVisible(false)} />
    </Header>
  );
};