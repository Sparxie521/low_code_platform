import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Modal, Button, Alert, Space, message } from 'antd';
import { SyncOutlined, WarningOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { useSelector, useDispatch } from 'react-redux';
import type { RootState } from '../store';
import {
  setDslText,
  setDslError,
  setSelectedId,
  applyDsl,
  restoreLastValid,
} from '../store/designerSlice';
import { fieldsToDsl, dslToFields, validateDsl, generateSampleDsl } from '../utils/dsl';

export const DslEditorPanel: React.FC<{ visible: boolean; onClose: () => void }> = ({
  visible,
  onClose,
}) => {
  const dispatch = useDispatch();
  const { fields, dslText, dslError } = useSelector((s: RootState) => s.designer);
  const [localText, setLocalText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dslErrorRef = useRef(dslError);
  dslErrorRef.current = dslError;
  const dslTextRef = useRef(dslText);
  dslTextRef.current = dslText;
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;

  const handleLocateSource = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea || dslError?.line === undefined) return;
    const lines = localText.split('\n');
    const line = Math.max(1, Math.min(dslError.line, lines.length));
    const before = lines.slice(0, line - 1).reduce((sum, item) => sum + item.length + 1, 0);
    const column = Math.max(1, dslError.column ?? 1);
    const offset = Math.min(localText.length, before + column - 1);
    textarea.focus();
    textarea.setSelectionRange(offset, offset);
    // 让 textarea 滚到光标所在行
    const lineHeight = 18;
    textarea.scrollTop = Math.max(0, (line - 1) * lineHeight - textarea.clientHeight / 2);
  }, [dslError, localText]);

  const handleLocateField = useCallback(() => {
    if (!dslError?.nodeId) return;
    dispatch(setSelectedId(dslError.nodeId));
    onClose();
  }, [dslError, dispatch, onClose]);

  // 打开时同步：有未处理的源码错误则保留原文本并重新校验，否则从当前画布刷新。
  useEffect(() => {
    if (!visible) return;
    const text = dslErrorRef.current
      ? dslTextRef.current || fieldsToDsl(fieldsRef.current)
      : fieldsToDsl(fieldsRef.current);
    setLocalText(text);
    dispatch(setDslText(text));
    const result = validateDsl(text);
    dispatch(setDslError('error' in result ? result.error : null));
  }, [visible, dispatch]);

  const handleTextChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const text = e.target.value;
      setLocalText(text);
      dispatch(setDslText(text));

      // 实时校验
      const result = validateDsl(text);
      if ('error' in result) {
        dispatch(setDslError(result.error));
      } else {
        dispatch(setDslError(null));
      }
    },
    [dispatch],
  );

  const handleApply = useCallback(() => {
    const result = dslToFields(localText);
    if (result.error) {
      dispatch(setDslError(result.error));
      message.error('DSL 校验失败，请修正后再应用');
      return;
    }
    dispatch(applyDsl(result.fields));
    message.success('DSL 已同步到画布');
    onClose();
  }, [localText, dispatch, onClose]);

  const handleRestore = useCallback(() => {
    dispatch(restoreLastValid());
    const restored = fieldsToDsl(fields);
    setLocalText(restored);
    dispatch(setDslText(restored));
    dispatch(setDslError(null));
    message.info('已恢复到最后有效画布');
  }, [fields, dispatch]);

  const handleSyncFromCanvas = useCallback(() => {
    const text = fieldsToDsl(fields);
    setLocalText(text);
    dispatch(setDslText(text));
    dispatch(setDslError(null));
    message.success('已从画布同步最新 DSL');
  }, [fields, dispatch]);

  const handleLoadSample = useCallback(() => {
    const sample = generateSampleDsl();
    setLocalText(sample);
    dispatch(setDslText(sample));
    dispatch(setDslError(null));
  }, [dispatch]);

  return (
    <Modal
      title="表单 DSL 源码编辑"
      open={visible}
      onCancel={onClose}
      width={720}
      footer={[
        <Button key="restore" onClick={handleRestore} disabled={!fields.length}>
          恢复有效画布
        </Button>,
        <Button key="sync" icon={<SyncOutlined />} onClick={handleSyncFromCanvas}>
          从画布同步
        </Button>,
        <Button key="sample" onClick={handleLoadSample}>
          加载示例
        </Button>,
        <Button
          key="apply"
          type="primary"
          onClick={handleApply}
          disabled={!!dslError}
          icon={dslError ? <WarningOutlined /> : <CheckCircleOutlined />}
        >
          应用到画布
        </Button>,
      ]}
    >
      {dslError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message={
            <Space direction="vertical" size={0}>
              <span>
                {dslError.path && <code>{dslError.path}</code>}
                {dslError.line !== undefined && (
                  <span>
                    {' '}
                    (行 {dslError.line}
                    {dslError.column !== undefined ? `, 列 ${dslError.column}` : ''})
                  </span>
                )}
              </span>
              <span>{dslError.reason}</span>
              {dslError.suggestion && (
                <span style={{ color: '#666' }}>建议: {dslError.suggestion}</span>
              )}
              <Space size={4} wrap>
                {dslError.nodeId && (
                  <Button type="link" size="small" onClick={handleLocateField}>
                    定位到字段 {dslError.path}
                  </Button>
                )}
                {dslError.line !== undefined && (
                  <Button type="link" size="small" onClick={handleLocateSource}>
                    定位到源码 {dslError.line}:{dslError.column ?? 1}
                  </Button>
                )}
              </Space>
            </Space>
          }
        />
      )}

      <textarea
        ref={textareaRef}
        value={localText}
        onChange={handleTextChange}
        style={{
          width: '100%',
          height: 400,
          fontFamily: 'monospace',
          fontSize: 13,
          padding: 12,
          border: dslError ? '1px solid #ff4d4f' : '1px solid #d9d9d9',
          borderRadius: 4,
          resize: 'vertical',
        }}
        spellCheck={false}
        placeholder='输入 JSON 格式 DSL，例如: { "fields": [...] }'
      />

      <div style={{ marginTop: 8, color: '#999', fontSize: 12 }}>
        支持字段: id, type, name, label, props, required, defaultValue, minLength, maxLength,
        pattern, min, max, computed, rules, children
      </div>
    </Modal>
  );
};
