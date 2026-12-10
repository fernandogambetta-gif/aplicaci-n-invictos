      { merge: false },
    );
  },

  voidSocietyContribution: async (
    contributionId: string,
    reason: string,
    requestingUserId: string,
  ): Promise<void> => {
    if (!db) throw new Error('Firestore no inicializado');
    const admin = await assertAdminUser(requestingUserId);
    const cleanReason = String(reason || '').trim();

    if (!cleanReason) {
      throw new Error('Indicá el motivo de la anulación.');
    }

    const ref = doc(
      db,
      COLLECTIONS.SOCIETY_CONTRIBUTIONS,
      contributionId,
    );

    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('No se encontró el aporte.');

    const data = snap.data() as SocietyContribution;
    if (data.voided) return;

    await updateDoc(ref, {
      voided: true,
      voidedAt: Date.now(),
      voidedByUserId: admin.id,
      voidedByUserName: admin.name,
      voidReason: cleanReason,
    });
  },

  // ================= EXPORT =================
  exportSalesToCSV: (sales: Sale[]) => {
    if (!sales.length) return;

    const headers = [
      'ID Venta,Fecha,Vendedor,Producto,Cantidad,Precio Unitario,Subtotal,Total Venta,Metodo Pago',
    ];

    const rows = sales.flatMap((sale) =>
      sale.items.map((item) => {
        const date = new Date(sale.timestamp)
          .toLocaleString()
          .replace(',', '');

        return `${sale.id},"${date}","${sale.userName}","${item.productName}",${item.quantity},${item.priceAtSale},${item.subtotal},${sale.total},${sale.paymentMethod}`;
      }),
    );

    StorageService.downloadCSV(
      headers.concat(rows).join('\n'),
      'reporte_ventas.csv',
    );
  },

  exportInventoryToCSV: (products: Product[]) => {
    if (!products.length) return;

    const headers = [
      'Codigo,Codigo Barras,Producto,Talle,Color,Categoria,Proveedor,Costo,Precio,Stock,Stock Minimo,Descripcion',
    ];

    const rows = products.map(
      (p) =>
        `"${p.code || ''}","${p.barcode || ''}","${p.name || ''}","${p.size || ''}","${p.color || ''}","${p.category || ''}","${p.provider || ''}",${p.cost || 0},${p.price || 0},${p.stock || 0},${p.minStock ?? ''},"${p.description || ''}"`,
    );

    StorageService.downloadCSV(
      headers.concat(rows).join('\n'),
      'inventario_invictos.csv',
    );
  },

  downloadCSV: (content: string, fileName: string) => {
    const blob = new Blob(
      [content],
      { type: 'text/csv;charset=utf-8;' },
    );

    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);

    link.href = url;
    link.download = fileName;
    link.click();

    URL.revokeObjectURL(url);
  },
};
