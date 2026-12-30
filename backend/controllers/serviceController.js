import mongoose from "mongoose";
import Service from "../models/Service.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import { asyncHandler } from "../middleware/errorMiddleware.js";
import config from "../config/environment.js";

const BASE64_REGEX = /^[A-Za-z0-9+/]*={0,2}$/;

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const formatService = (service) => {
  const obj = service.toObject ? service.toObject() : { ...service };

  if (Array.isArray(obj.media)) {
    obj.media = obj.media.map((item) => ({
      ...item,
      data: Buffer.isBuffer(item.data) ? item.data.toString('base64') : item.data,
    }));
  }

  if (obj.provider && obj.provider.photo && Buffer.isBuffer(obj.provider.photo.data)) {
    obj.provider = {
      ...obj.provider,
      photo: {
        contentType: obj.provider.photo.contentType,
        data: obj.provider.photo.data.toString('base64'),
      },
    };
  }

  return obj;
};

const parseMediaArray = (media) => {
  const mediaArray = [];
  if (!Array.isArray(media)) return { mediaArray };

  for (const item of media) {
    if (!item.data || !item.contentType || typeof item.data !== 'string') {
      return { error: "Invalid media file format" };
    }

    if (!config.allowedImageTypes.includes(item.contentType)) {
      return { error: `Invalid file type. Allowed types: ${config.allowedImageTypes.join(', ')}` };
    }

    if (!BASE64_REGEX.test(item.data)) {
      return { error: "Invalid base64 image data" };
    }

    const buffer = Buffer.from(item.data, 'base64');
    if (buffer.length > config.maxFileSize) {
      return { error: `File size too large. Maximum size: ${Math.floor(config.maxFileSize / (1024 * 1024))}MB` };
    }

    mediaArray.push({
      data: buffer,
      contentType: item.contentType,
      filename: item.filename || undefined,
    });
  }

  return { mediaArray };
};

// @desc    Create a service (provider only)
// @route   POST /api/services
// @access  Private (provider only)
export const createService = asyncHandler(async (req, res) => {
  const { serviceName, description, price, media } = req.body;

  // Validate required fields (allow price === 0)
  if (!serviceName || price === undefined || price === null || price === '') {
    return res.status(400).json({ 
      success: false,
      message: "Service name and price are required" 
    });
  }

  // Check user role
  if (req.user.role !== "provider") {
    return res.status(403).json({ 
      success: false,
      message: "Only providers can create services" 
    });
  }

  // Validate price
  const numericPrice = parseFloat(price);
  if (Number.isNaN(numericPrice) || numericPrice < 0) {
    return res.status(400).json({ 
      success: false,
      message: "Price must be a valid non-negative number" 
    });
  }

  const { mediaArray, error: mediaError } = parseMediaArray(media);
  if (mediaError) {
    return res.status(400).json({ success: false, message: mediaError });
  }

  const service = await Service.create({
    provider: req.user._id,
    serviceName: serviceName.trim(),
    description: description ? description.trim() : undefined,
    price: numericPrice,
    media: mediaArray,
  });

  res.status(201).json({
    success: true,
    message: "Service created successfully",
    data: formatService(service)
  });
});

// @desc    Get all services or filter by search/provider/price
// @route   GET /api/services
// @access  Public
export const getServices = asyncHandler(async (req, res) => {
  const { search, provider, sortBy, order = 'asc', minPrice, maxPrice, page = 1, limit = 10 } = req.query;

  // Validate pagination parameters
  const pageNum = Math.max(1, parseInt(page) || 1);
  const limitNum = Math.min(50, Math.max(1, parseInt(limit) || 10)); // Max 50 items per page

  let filter = {};
  if (provider) {
    if (!mongoose.Types.ObjectId.isValid(provider)) {
      return res.status(400).json({ success: false, message: "Invalid provider ID" });
    }
    filter.provider = provider;
  }

  if (search) {
    const searchTerm = escapeRegex(search.trim());
    if (searchTerm) {
      filter.$or = [
        { serviceName: { $regex: searchTerm, $options: 'i' } },
        { description: { $regex: searchTerm, $options: 'i' } },
      ];
    }
  }

  // Validate price filters
  if (minPrice !== undefined || maxPrice !== undefined) {
    const priceFilter = {};
    if (minPrice !== undefined && minPrice !== '') {
      const min = parseFloat(minPrice);
      if (!Number.isNaN(min) && min >= 0) {
        priceFilter.$gte = min;
      }
    }
    if (maxPrice !== undefined && maxPrice !== '') {
      const max = parseFloat(maxPrice);
      if (!Number.isNaN(max) && max >= 0) {
        priceFilter.$lte = max;
      }
    }
    if (Object.keys(priceFilter).length > 0) {
      filter.price = priceFilter;
    }
  }

  const sortOptions = {};
  const validSortFields = ['serviceName', 'price', 'createdAt', 'ratings'];
  if (sortBy && validSortFields.includes(sortBy)) {
    sortOptions[sortBy] = order === 'desc' ? -1 : 1;
  } else {
    sortOptions.createdAt = -1; // Default sort by newest
  }

  const skip = (pageNum - 1) * limitNum;

  const services = await Service.find(filter)
    .sort(sortOptions)
    .skip(skip)
    .limit(limitNum)
    .populate('provider', 'name contact photo');

  const total = await Service.countDocuments(filter);

  res.json({
    success: true,
    total,
    page: pageNum,
    pages: Math.ceil(total / limitNum),
    services: services.map(formatService),
  });
});

// @desc    Update a service (provider only, owner only)
// @route   PUT /api/services/:id
// @access  Private (provider only)
export const updateService = asyncHandler(async (req, res) => {
  const { serviceName, description, price, media } = req.body;
  const serviceId = req.params.id;

  // Validate required fields (allow price === 0)
  if (!serviceName || price === undefined || price === null || price === '') {
    return res.status(400).json({ 
      success: false,
      message: "Service name and price are required" 
    });
  }

  const numericPrice = parseFloat(price);
  if (Number.isNaN(numericPrice) || numericPrice < 0) {
    return res.status(400).json({ 
      success: false,
      message: "Price must be a valid non-negative number" 
    });
  }

  // Find the service
  const service = await Service.findById(serviceId);
  if (!service) {
    return res.status(404).json({ 
      success: false,
      message: "Service not found" 
    });
  }

  // Check if user is the owner of the service
  if (service.provider.toString() !== req.user._id.toString()) {
    return res.status(403).json({ 
      success: false,
      message: "You can only update your own services" 
    });
  }

  const updates = {
    serviceName: serviceName.trim(),
    description: description !== undefined ? description.trim() : service.description,
    price: numericPrice,
  };

  // Only replace media when explicitly supplied (omitting keeps existing images)
  if (media !== undefined) {
    const { mediaArray, error: mediaError } = parseMediaArray(media);
    if (mediaError) {
      return res.status(400).json({ success: false, message: mediaError });
    }
    updates.media = mediaArray;
  }

  const updatedService = await Service.findByIdAndUpdate(
    serviceId,
    updates,
    { new: true }
  ).populate('provider', 'name contact photo');

  res.json({
    success: true,
    message: "Service updated successfully",
    data: formatService(updatedService)
  });
});

// @desc    Delete a service (provider only, owner only)
// @route   DELETE /api/services/:id
// @access  Private (provider only)
export const deleteService = asyncHandler(async (req, res) => {
  const serviceId = req.params.id;

  // Find the service
  const service = await Service.findById(serviceId);
  if (!service) {
    return res.status(404).json({ 
      success: false,
      message: "Service not found" 
    });
  }

  // Check if user is the owner of the service
  if (service.provider.toString() !== req.user._id.toString()) {
    return res.status(403).json({ 
      success: false,
      message: "You can only delete your own services" 
    });
  }

  // Clean up conversations and messages tied to this service
  const conversations = await Conversation.find({ serviceId }).select('_id');
  const conversationIds = conversations.map((c) => c._id);
  if (conversationIds.length > 0) {
    await Message.deleteMany({ conversationId: { $in: conversationIds } });
    await Conversation.deleteMany({ _id: { $in: conversationIds } });
  }

  await Service.findByIdAndDelete(serviceId);

  res.json({ 
    success: true,
    message: "Service deleted successfully" 
  });
});

// This controller handles service-related operations.
// It includes functionality to create a service (restricted to providers) and to retrieve services with optional filtering and sorting.