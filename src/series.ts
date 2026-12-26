// 첫 화면의 시리즈 목록은 이 순서대로 나온다.
// 읽는 순서가 날짜순과 다른 시리즈만 order에 글 순서를 적는다.
export const series = {
  'cloud-native': {
    name: '클라우드 네이티브 이해와 실습',
    short: '클라우드 네이티브',
    order: [
      'cloud-basics', 'cloud-services', 'cloud-native-basics', 'container-docker', 'container-internals',
      'kubernetes-basics', 'container-platform-architecture', 'cloud-adoption-korea', 'iaas-kubernetes-install',
      'container-platform-hands-on', 'container-platform-msa-deploy', 'cloud-native-principles',
      'msa-1-ddd-bounded-context', 'msa-2-distributed-patterns', 'kubernetes-1-node-namespace',
      'kubernetes-2-pod-deployment', 'kubernetes-3-service-ingress', 'kubernetes-4-volume',
      'kubernetes-5-statefulset-daemonset', 'kubernetes-6-configmap-secret', 'kubernetes-7-job-cronjob',
      'kubernetes-8-networkpolicy-rbac',
    ],
  },
  cicd: { name: 'Spring Boot 프로젝트 CI/CD 구축', short: 'CI/CD 구축' },
  'spring-boot': { name: '스프링부트 실행 과정', short: '스프링부트 실행 과정' },
  rag: { name: 'RAG', short: 'RAG' },
  ai: {
    name: 'AI',
    short: 'AI',
    order: [
      'statistics-for-ai', 'context-engineering', 'before-transformer', 'transformer', 'llm-training',
      'data-analysis-pipeline', 'rag-basics', 'tool-calling-agent-mcp',
    ],
  },
  database: { name: '관계형 데이터베이스', short: '관계형 데이터베이스' },
  java: { name: 'Java', short: 'Java' },
  os: { name: 'OS', short: 'OS' },
} satisfies Record<string, { name: string; short: string; order?: string[] }>;
