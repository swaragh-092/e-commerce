import { useCallback, useRef, useState } from 'react';
import { useNotification } from '../../../context/NotificationContext';
import { getApiErrorMessage } from '../../../utils/apiErrors';

export const useOptimisticCart = (updateItem, removeItem) => {
    const { notify } = useNotification();
    const [optimisticQtys, setOptimisticQtys] = useState({});
    const [removingIds, setRemovingIds] = useState(new Set());
    const [updatingIds, setUpdatingIds] = useState(new Set());
    const pendingRef = useRef({});
    const getQty = (item) => optimisticQtys[item.id] ?? item.quantity;
    const handleUpdate = useCallback(async (itemId, newQty) => {
        if (newQty < 1) return;
        setOptimisticQtys(p => ({ ...p, [itemId]: newQty }));
        setUpdatingIds(p => new Set([...p, itemId]));
        clearTimeout(pendingRef.current[itemId]);
        pendingRef.current[itemId] = setTimeout(async () => {
            try { await updateItem(itemId, newQty); }
            catch (err) { notify(getApiErrorMessage(err, 'Could not update quantity. Please try again.'), 'error'); }
            finally {
                setOptimisticQtys(p => { const n = { ...p }; delete n[itemId]; return n; });
                setUpdatingIds(p => { const n = new Set(p); n.delete(itemId); return n; });
            }
        }, 400);
    }, [updateItem, notify]);
    const handleRemove = useCallback(async (itemId) => {
        setRemovingIds(p => new Set([...p, itemId]));
        try { await removeItem(itemId); }
        catch (err) {
            setRemovingIds(p => { const n = new Set(p); n.delete(itemId); return n; });
            notify(getApiErrorMessage(err, 'Could not remove item. Please try again.'), 'error');
        }
    }, [removeItem, notify]);
    return { getQty, handleUpdate, handleRemove, removingIds, updatingIds };
};
