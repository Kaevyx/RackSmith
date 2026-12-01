import type {NextConfig} from 'next';

const config:NextConfig={devIndicators:false,...(process.env.DOCKER_BUILD==='1'?{output:'standalone' as const}:{})};

export default config;
