import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { base_url } from '../api';
import axios from 'axios';
import RadarChart from '../components/radar_chart';
import GaugeChart from '../components/gauge_chart';
import { Row, Col, Table } from 'react-bootstrap';
import Footer from '../components/footer';
import Navbar from '../components/navbar';
import { accessibilityTables } from '../data/accessibility_tables';
import { getAccessibilityMetrics } from '../data/accessibility_metrics';
import accessibilityScores from '../data/accessibility_scores.json';

export const scoreNumber = value => {
    if (value == null || String(value).trim() === '') return null;
    const number = Number(String(value).replace(',', '.'));
    return Number.isFinite(number) ? number : null;
};

const auditLabels = {
    present: 'Media present',
    counted: 'Count available',
    no_match: 'No match in audit',
    no_matching_metadata: 'No metadata in audit',
    no_endpoint: 'No endpoint',
    dns_failed: 'DNS lookup failed',
    timeout: 'Timed out',
    connection_failed: 'Connection failed',
    archived_score: 'Recorded value',
    refreshed: 'Recalculated',
    unverified: 'Unverified',
};

function AuditDetails({ record }) {
    if (!record) return <span className="text-muted">—</span>;
    const httpStatus = /^http_(\d+)$/.exec(record.status);
    let summary = auditLabels[record.status] || (httpStatus ? `HTTP ${httpStatus[1]}` : 'Unverified');
    if (typeof record.distinct_tags === 'number') summary = `${record.distinct_tags} distinct tags`;
    if (typeof record.tagged === 'number') summary = `${record.tagged} of ${record.total} tagged`;
    const refreshed = record.status === 'refreshed' || record.status === 'unverified';
    if (refreshed && typeof record.raw_count === 'number' && record.total != null) {
        summary = `${record.raw_count} of ${record.total}` + (record.status === 'unverified' ? ' (incomplete)' : '');
    }
    if (!record.archive_details && !record.message) return <span>{summary}</span>;
    return (
        <details>
            <summary>{summary}</summary>
            {refreshed && <p className="mt-1 mb-1">{record.message}</p>}
            {record.status === 'unverified' && record.previousPresence && (
                <p className="mt-1 mb-1">A previous presence check confirmed this media type.</p>
            )}
            {refreshed && record.source && /^https?:\/\//.test(record.source) && (
                <a href={record.source} target="_blank" rel="noreferrer">Evidence source</a>
            )}
            {refreshed && record.shared_endpoint && (
                <p className="mt-1 mb-1">Multiple datasets list this SPARQL endpoint.</p>
            )}
            {record.files?.length > 0 && (
                <ul className="mt-1 mb-1">
                    {record.files.map(file => (
                        <li key={file.source}>{file.bytes.toLocaleString()} bytes
                            {' '}<a href={file.source} target="_blank" rel="noreferrer">Dump file</a>
                        </li>
                    ))}
                </ul>
            )}
            {record.archive_details && (
                <p className="mt-1 mb-0">{refreshed && <strong>Archived check </strong>}{record.archive_details}</p>
            )}
        </details>
    );
}

function FairnessInfo(){
    const location = useLocation();
    const queryParams = new URLSearchParams(location.search);
    const dataset_id = queryParams.get('dataset_id');
    const [fairness_data, setFairnessData] = useState({});
    const [dataset_metadata, setDatasetMetadata] = useState(null);
    const [showDownloads, setShowDownloads] = useState(false);
    const [scoresLoading, setScoresLoading] = useState(true);
    const [metadataLoading, setMetadataLoading] = useState(true);
    const [scoresError, setScoresError] = useState(null);
    const [metadataError, setMetadataError] = useState(null);
    const [auditSnapshot, setAuditSnapshot] = useState(null);
    const [refreshSnapshot, setRefreshSnapshot] = useState(null);

    useEffect(() => {
        const controller = new AbortController();
        fetch(`${process.env.PUBLIC_URL}/accessibility-audit.json`, { signal: controller.signal })
            .then(response => response.ok ? response.json() : null)
            .then(snapshot => { if (!controller.signal.aborted) setAuditSnapshot(snapshot); })
            .catch(() => {});
        fetch(`${process.env.PUBLIC_URL}/accessibility-refresh.json`, { signal: controller.signal })
            .then(response => response.ok ? response.json() : null)
            .then(snapshot => { if (!controller.signal.aborted) setRefreshSnapshot(snapshot); })
            .catch(() => {});
        return () => controller.abort();
    }, []);
    const datasetAudit = auditSnapshot?.datasets?.[dataset_id];
    const datasetRefresh = refreshSnapshot?.datasets?.[dataset_id];
    const displayedScores = { ...fairness_data, ...datasetRefresh?.scores };
    // Filter and search for accessibility table
    const [searchTerm, setSearchTerm] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('all');

    useEffect(() => {
        let active = true;
        const controller = new AbortController();
        const localScores = dataset_id ? accessibilityScores[dataset_id] : null;
        setFairnessData(localScores || {});
        setDatasetMetadata(localScores ? {
            identifier: dataset_id,
            title: localScores.title || dataset_id,
            domain: localScores.domain || '',
            keywords: [],
        } : null);
        setScoresError(null);
        setMetadataError(null);
        // Render the packaged CSV data immediately; backend requests can
        // replace it with richer, current data when they finish.
        setScoresLoading(!localScores);
        setMetadataLoading(!localScores);
        setShowDownloads(false);
        if (!dataset_id) {
            setScoresError('No dataset selected. Open a dataset from the cloud or search page.');
            setScoresLoading(false);
            setMetadataLoading(false);
            return () => { active = false; controller.abort(); };
        }
        const encodedId = encodeURIComponent(dataset_id);
        const load = async (endpoint, setData, setError, setLoading, message) => {
            try {
                const response = await axios.get(`${base_url}/AccessibleLOD_data/${endpoint}/${encodedId}`, { signal: controller.signal });
                if (!response.data || typeof response.data !== 'object' || Array.isArray(response.data)) throw new Error('Invalid dataset response');
                if (active) setData(response.data);
            } catch (error) {
                if (active && endpoint === 'accessibility_data' && accessibilityScores[dataset_id]) {
                    setData(accessibilityScores[dataset_id]);
                } else if (active && endpoint === 'dataset_metadata' && accessibilityScores[dataset_id]) {
                    const row = accessibilityScores[dataset_id];
                    setData({ identifier: dataset_id, title: row.title || dataset_id, domain: row.domain || '', keywords: [] });
                } else if (active) {
                    setError(message);
                }
            } finally {
                if (active) setLoading(false);
            }
        };
        load('accessibility_data', setFairnessData, setScoresError, setScoresLoading, 'Accessibility scores are unavailable for this dataset.');
        load('dataset_metadata', setDatasetMetadata, setMetadataError, setMetadataLoading, 'Dataset information is unavailable.');
        return () => { active = false; controller.abort(); };
    }, [dataset_id]);

    const overallRaw = scoreNumber(displayedScores.overall_score_with_special ?? displayedScores.sum_overall);
    const overallScore = overallRaw == null ? null : Math.max(0, Math.min(1, overallRaw / 6));
    const f_chart_categories = ['Operable', 'Understandable', 'Robust', 'Perceivable'];
    const f_values = f_chart_categories.map(category => scoreNumber(
        displayedScores[`${category.toLowerCase()}_score`] ?? displayedScores[category.toLowerCase()]
    ));
    const radarReady = f_values.some(value => value != null);

    const getScoreColor = (value) => {
        const numValue = parseFloat(value);
        if (isNaN(numValue) || value === '' || value === null) return 'text-muted';
        if (numValue === 1) return 'text-success fw-bold';
        if (numValue === 0) return 'text-danger fw-bold';
        return 'text-warning fw-bold';
    };

    const getScoreBadge = (value) => {
        const numValue = parseFloat(value);
        if (isNaN(numValue) || value === '' || value === null) return 'secondary';
        if (numValue === 1) return 'success';
        if (numValue === 0) return 'danger';
        return 'warning';
    };

    const renderValue = (value) => {
        if (value === '' || value === null || value === undefined) {
            return <span className="text-muted fst-italic">N/A</span>;
        }
        const numValue = parseFloat(value);
        if (!isNaN(numValue)) {
            return <span className={getScoreColor(value)}>{numValue.toFixed(4)}</span>;
        }
        return <span>{value}</span>;
    };

    const displayedDetails = { ...datasetAudit };
    for (const [key, details] of Object.entries(datasetRefresh?.details || {})) {
        displayedDetails[key] = {
            ...details,
            previousPresence: details.present !== true && datasetAudit?.[key]?.status === 'present',
        };
    }
    const accessibilityMetrics = getAccessibilityMetrics(displayedScores, displayedDetails)
        .filter(metric => {
            const matchesSearch = metric.label.toLowerCase().includes(searchTerm.toLowerCase());
            const matchesCategory = categoryFilter === 'all' || metric.category === categoryFilter;
            return matchesSearch && matchesCategory;
        });
    const hasDatasetInformation = Boolean(dataset_metadata && (
        dataset_metadata.website || dataset_metadata.license ||
        dataset_metadata.contact_point?.email || dataset_metadata.contact_point?.name ||
        dataset_metadata.sparql?.length || dataset_metadata.other_download?.length ||
        dataset_metadata.full_download?.length
    ));

    const categories = ['all', ...accessibilityTables.flatMap(table => table.groups.map(group => group.name))];

    return (
        <>
        <div className="container-fluid mt-3 px-4">
            <Navbar />
        </div>
            <div className="container mt-3">
                <div className="text-center mb-4">
                {dataset_metadata?.keywords?.includes("ontology") ? (
                    <>
                    <h1 className="d-inline mb-4">{dataset_metadata?.title || dataset_id || 'Dataset'}</h1>
                    <span className="badge bg-warning text-dark d-inline ms-2">Ontology</span>
                    </>
                ) : (
                    <>
                    <h1 className="d-inline mb-4">{dataset_metadata?.title || dataset_id || 'Dataset'}</h1>
                    <span className="badge bg-secondary d-inline ms-2">Dataset</span>
                    </>
                )}
                </div>

                {dataset_metadata?.description ? (
                    <p className="text-justify mb-5">{typeof dataset_metadata.description === 'string' ? dataset_metadata.description : dataset_metadata.description.en || 'No description available.'}</p>
                ) : (
                    <p className="text-center mb-5">{metadataLoading ? 'Loading dataset information…' : 'No description available.'}</p>
                )}

            {metadataError && <p role="alert" className="text-center">{metadataError}</p>}
            {hasDatasetInformation && (
                <div className="card shadow-sm p-4 mb-5">
                    <h5 className="mb-3">Dataset Information</h5>
                    <Row>
                        {dataset_metadata.website && (
                            <Col md={6} className="mb-3">
                                <strong>Website: </strong>
                                <a href={dataset_metadata.website} target="_blank" rel="noopener noreferrer">
                                    {dataset_metadata.website}
                                </a>
                            </Col>
                        )}
                        {dataset_metadata.license ? (
                            <Col md={6} className="mb-3">
                                <strong>License: </strong>{dataset_metadata.license}
                            </Col>
                        ) : (
                            <Col md={6} className="mb-3">
                                <strong>License: </strong>Not specified
                            </Col>
                        )}
                        {dataset_metadata.contact_point?.email || dataset_metadata.contact_point?.name ? (
                            <Col md={6} className="mb-3">
                                <strong>Contact point</strong> <br />
                                <strong>email: </strong>{dataset_metadata.contact_point?.email} <br />
                                <strong>name: </strong>{dataset_metadata.contact_point?.name}
                            </Col>
                        ) : (
                            <Col md={6} className="mb-3">
                                <strong>Contact point not specified</strong>
                            </Col>
                        )}
                        {dataset_metadata.sparql?.[0] ? (
                            <Col md={6} className="mb-3">
                                <strong>SPARQL Endpoint: </strong>
                                <a href={dataset_metadata.sparql?.[0].access_url} target="_blank" rel="noopener noreferrer">
                                    {dataset_metadata.sparql?.[0].access_url}
                                </a>
                            </Col>
                        ) : (
                            <Col md={6} className="mb-3">
                                <strong>SPARQL Endpoint: </strong>Not specified
                            </Col>
                        )}
                        {(dataset_metadata?.other_download?.length > 0 || dataset_metadata?.full_download?.length > 0) && (
                             <Col md={6} className="mb-3">
                                <button
                                    className="btn btn-outline-secondary"
                                    onClick={() => setShowDownloads(!showDownloads)}
                                >
                                    {showDownloads ? 'Hide Downloadable Resources' : 'Show Downloadable Resources'}
                                </button>
                            </Col>
                        )}
                        {showDownloads && (
                            <div className="card shadow-sm p-4 mb-5">
                                <h5 className="mb-3">Downloadable Resources</h5>
                                {[...(dataset_metadata.full_download || []), ...(dataset_metadata.other_download || [])].map((item, index) => (
                                    <div key={index} className="mb-3">
                                        <p className="mb-1">
                                            <strong>{item.title || "Untitled resource"}</strong>
                                        </p>
                                        <a href={item.access_url || item.download_url} target="_blank" rel="noopener noreferrer" className="btn btn-outline-primary btn-sm">
                                            {item.access_url || item.download_url}
                                        </a>
                                    </div>
                                ))}
                            </div>
                        )}
                    </Row>
                </div>
            )}

                {!scoresLoading && (overallScore != null || radarReady) ? (
                    <Row className="g-4">
                    {overallScore != null && <Col md={6} sm={12}>
                        <div className="card shadow-sm p-3">
                        <h5 className="card-title text-center">Accessibility</h5>
                        <GaugeChart label="Overall Score" value={overallScore} />
                        </div>
                    </Col>}

                    {radarReady && <Col md={6} sm={12}>
                        <div className="card shadow-sm p-3">
                        <h5 className="card-title text-center">Accessibility</h5>
                        <RadarChart
                            title={''}
                            categories={f_chart_categories}
                            seriesData={[{ name: fairness_data['KG'], data: f_values }]}
                            height={340}
                        />
                        </div>
                    </Col>}
                    </Row>
                ) : (
                    <p className="text-center" role={scoresError ? 'alert' : 'status'}>{scoresLoading ? 'Loading accessibility data…' : scoresError || 'Accessibility scores are unavailable for this dataset.'}</p>
                )}


                <div className="card shadow-sm p-4 mb-5 mt-5">
                    <div className="d-flex justify-content-between align-items-center mb-4">
                        <h4 className="mb-0">Accessibility Dimensions</h4>
                        <span className="badge bg-info text-dark">
                            {accessibilityMetrics.length} dimensions
                        </span>
                    </div>


                    <Row className="mb-4">
                        <Col md={6}>
                            <div className="input-group">
                                <span className="input-group-text bg-light">
                                    🔍
                                </span>
                                <input
                                    type="text"
                                    className="form-control"
                                    placeholder="Search metrics..."
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                />
                            </div>
                        </Col>
                        <Col md={6}>
                            <select
                                className="form-select"
                                value={categoryFilter}
                                onChange={(e) => setCategoryFilter(e.target.value)}
                            >
                                {categories.map(cat => (
                                    <option key={cat} value={cat}>
                                        {cat === 'all' ? 'All Categories' : cat}
                                    </option>
                                ))}
                            </select>
                        </Col>
                    </Row>


                    {datasetRefresh ? (
                        <p className="small text-muted mb-2">
                            Selected metrics refreshed {datasetRefresh.collected_at.slice(0, 10)}. The Details column shows raw results
                            and probe errors. Inconclusive checks display the archived score.
                        </p>
                    ) : datasetAudit && (
                        <p className="small text-muted mb-2">
                            Audit evidence collected {auditSnapshot.generated_at.slice(0, 10)}. Scores reflect the archived assessment.
                        </p>
                    )}
                    <div className="table-responsive">
                        <Table hover bordered className="mb-0 align-middle">
                            <thead className="table-dark">
                                <tr>
                                    <th>Dimension</th>
                                    <th>Category</th>
                                    <th className="text-center">Value</th>
                                    <th className="text-center">Status</th>
                                    <th>Details</th>
                                </tr>
                            </thead>
                            <tbody>
                                {accessibilityMetrics.length > 0 ? (
                                    accessibilityMetrics.map((metric) => (
                                        <tr key={metric.key} className="hover-highlight">
                                            <td>
                                                <strong>{metric.label}</strong>

                                            </td>
                                            <td>
                                                <span className={`badge bg-${
                                                    metric.category === 'Perceivable' ? 'info' :
                                                    metric.category === 'Operable' ? 'primary' :
                                                    metric.category === 'Understandable' ? 'teal' :
                                                    metric.category === 'Robust' ? 'indigo' :
                                                    metric.category === 'Accessibility for Blind or Visually Impaired Users' ? 'orange' :
                                                    metric.category === 'Accessibility for Deaf or Hard-of-hearing Users' ? 'pink' :
                                                    metric.category === 'Overall Scores' ? 'purple' :
                                                    'secondary'
                                                } text-white`}>
                                                    {metric.category}
                                                </span>
                                            </td>
                                            <td className="text-center">
                                                {renderValue(metric.value)}
                                            </td>
                                            <td className="text-center">
                                                {metric.value !== '' && metric.value !== null && !isNaN(parseFloat(metric.value)) ? (
                                                    <span className={`badge bg-${getScoreBadge(metric.value)}`}>
                                                        {parseFloat(metric.value) === 1 ? '✓ Good' :
                                                         parseFloat(metric.value) === 0 ? '✗ Poor' :
                                                         '⚠ Moderate'}
                                                    </span>
                                                ) : (
                                                    <span className="badge bg-secondary">—</span>
                                                )}
                                            </td>
                                            <td><AuditDetails record={metric.audit} /></td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan="5" className="text-center text-muted py-4">
                                            No metrics found matching your criteria
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </Table>
                    </div>


                    <div className="mt-4 p-3 bg-light rounded">
                        <h6 className="mb-3">Score Legend:</h6>
                        <Row>
                            <Col md={4}>
                                <span className="badge bg-success me-2">✓ Good</span>
                                <small>Score = 1</small>
                            </Col>
                            <Col md={4}>
                                <span className="badge bg-warning me-2">⚠ Moderate</span>
                                <small>All other scores</small>
                            </Col>
                            <Col md={4}>
                                <span className="badge bg-danger me-2">✗ Poor</span>
                                <small>Score = 0</small>
                            </Col>
                        </Row>
                    </div>
                </div>


            </div>
            <Footer />


            <style>{`
                .hover-highlight:hover {
                    background-color: #f8f9fa;
                    transition: background-color 0.2s ease;
                }
                .font-monospace {
                    font-family: 'Courier New', monospace;
                }
                .bg-teal {
                    background-color: #20c997 !important;
                }
                .bg-indigo {
                    background-color: #6610f2 !important;
                }
                .bg-purple {
                    background-color: #6f42c1 !important;
                }
                .bg-orange {
                    background-color: #fd7e14 !important;
                }
                .bg-pink {
                    background-color: #e83e8c !important;
                }

            `}</style>
        </>
      );
}

export default FairnessInfo;
