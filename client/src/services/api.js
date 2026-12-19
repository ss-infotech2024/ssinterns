import axios from "axios";
import { API_BASE } from "../config/api";

// Shared admin axios instance (backend URL comes from VITE_API_URL)
const API = axios.create({
    baseURL: API_BASE,
});

// Add the admin token to every request automatically
API.interceptors.request.use(
    (config) => {
        const token = localStorage.getItem("adminToken");
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// Response interceptor to handle auth errors
API.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response?.status === 401) {
            // Token is invalid or expired
            localStorage.removeItem("adminToken");
            window.location.href = "/admin";
        }
        return Promise.reject(error);
    }
);

export default API;
