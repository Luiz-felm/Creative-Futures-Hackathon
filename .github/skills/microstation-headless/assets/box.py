def point(x, y, z=0.0):
    return DPoint3d(x * UOR_PER_METER, y * UOR_PER_METER, z * UOR_PER_METER)


detail = DgnBoxDetail.InitFromCenterAndSize(point(0.6, 0.5, 0.4), point(1.2, 1.0, 0.8), True)
solid = ISolidPrimitive.CreateDgnBox(detail)
handle = EditElementHandle()
DraftingElementSchema.ToElement(handle, solid, None, model)
handle.AddToModel()