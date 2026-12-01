import React, { useEffect, useState } from 'react';
import { Layout, Button, Space } from 'antd';
import {
  UndoOutlined,
  RedoOutlined,
  ClearOutlined,
  EyeOutlined,
  SaveOutlined,
  CloudDownloadOutlined,
} from '@ant-design/icons';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../store';
import { clearDraft } from '../store';
import { clearCanvas, undo, redo, copyField, pasteField, loadFields } from '../store/designerSlice';
import { PreviewPanel } from './PreviewPanel';

const { Header } = Layout;

export const Toolbar: React.FC = () => {
  const dispatch = useDispatch();
  const { fields, selectedId } = useSelector((s: RootState) => s.designer);
  const [previewVisible, setPreviewVisible] = useState(false);

  // 全局快捷键监听
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        dispatch(undo());
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        dispatch(redo());
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
        if (selectedId) {
          e.preventDefault();
          dispatch(copyField(selectedId));
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
        e.preventDefault();
        dispatch(pasteField());
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [dispatch, selectedId]);

  // DSL 基础校验
  const validateDSL = () => {
    const names = new Set();
    for (const f of fields) {
      if (!f.name) {
        alert(`校验失败：字段 "${f.label}" 的 name 不能为空`);
        return false;
      }
      if (names.has(f.name)) {
        alert(`校验失败：字段名 "${f.name}" 重复`);
        return false;
      }
      names.add(f.name);
    }
    return true;
  };

  // 1. 保存到后端
  const handleSave = async () => {
    if (!validateDSL()) return;
    if (fields.length === 0) {
      alert('画布为空，请先添加组件');
      return;
    }

    // 弹窗让用户输入表单名称
    const formName = prompt('请输入表单名称：', '请输入表单名称');
    if (!formName) return; // 用户点取消，终止保存

    // 深拷贝 剥离 Redux Proxy
    const plainFields = JSON.parse(JSON.stringify(fields));

    const payload = {
      name: formName,
      dslJson: {
        fields: plainFields,
      },
    };

    try {
      const response = await fetch('http://10.101.182.4:3000/api/forms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const result = await response.json();
      console.info('后端返回结果:', result);
      alert('保存成功！数据已存入数据库。');
    } catch (error) {
      console.error('请求失败:', error);
      alert('保存失败！\n可能原因：\n1. 后端代码报 500 错误 \n2. 网络断开');
    }
  };

  // 2. 从后端拉取最新数据
  const handleLoad = async () => {
    try {
      const response = await fetch('http://10.101.182.4:3000/api/forms');
      if (!response.ok) throw new Error('拉取失败');
      const data = await response.json();
      console.info('拉取到的数据:', data);

      if (Array.isArray(data) && data.length > 0) {
        const latest = data[data.length - 1];

        if (latest.dslJson && latest.dslJson.fields) {
          dispatch(loadFields(latest.dslJson.fields));
          alert(`拉取成功！已恢复表单：${latest.name}`);
        } else {
          alert('数据格式不符，找不到 dslJson.fields');
        }
      } else {
        alert('后端还没有数据哦，先点击保存吧！');
      }
    } catch (error) {
      console.error(error);
      alert('拉取失败，请检查网络或接口状态');
    }
  };

  // 3. 导出本地 JSON 文件
  const handleExportLocal = () => {
    if (!validateDSL()) return;

    const formName = prompt('请输入要导出的表单名称：', '设备借用申请');
    if (!formName) return;

    const dsl = {
      id: `form_${Date.now()}`,
      version: 1,
      title: formName,
      layout: { labelWidth: 100, columns: 1 },
      fields: JSON.parse(JSON.stringify(fields)),
    };
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(dsl, null, 2));
    const a = document.createElement('a');
    a.setAttribute('href', dataStr);
    a.setAttribute('download', `${formName}.json`);
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <Header
      style={{
        background: '#fff',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '0 24px',
        borderBottom: '1px solid #f0f0f0',
      }}
    >
      <div style={{ fontSize: 18, fontWeight: 'bold' }}>低代码表单设计器</div>

      <Space>
        <Button icon={<UndoOutlined />} onClick={() => dispatch(undo())}>
          撤销
        </Button>
        <Button icon={<RedoOutlined />} onClick={() => dispatch(redo())}>
          重做
        </Button>
        <Button
          icon={<ClearOutlined />}
          danger
          onClick={() => {
            if (confirm('确定清空画布吗？这也会清除本地草稿。')) {
              dispatch(clearCanvas());
              clearDraft();
            }
          }}
        >
          清空
        </Button>

        <Button icon={<EyeOutlined />} type="dashed" onClick={() => setPreviewVisible(true)}>
          预览
        </Button>

        <Button icon={<CloudDownloadOutlined />} onClick={handleLoad}>
          回读表单
        </Button>
        <Button icon={<SaveOutlined />} type="primary" onClick={handleSave}>
          保存到后端
        </Button>

        <Button onClick={handleExportLocal}>下载 JSON</Button>
      </Space>

      <PreviewPanel visible={previewVisible} onClose={() => setPreviewVisible(false)} />
    </Header>
  );
};
