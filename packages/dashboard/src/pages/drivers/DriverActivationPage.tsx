import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, XCircle, Clock, Eye, ChevronDown } from 'lucide-react';
import { api } from '../../services/api.service';
import { DriverValidationStatus } from '@ryvo/shared';

interface DriverPendingReview {
  id: string;
  user: { firstName: string; lastName: string; email: string; phone: string };
  validationStatus: DriverValidationStatus;
  currentStage: string;
  onboardingCountry: string;
  submittedAt: string;
  documents: Array<{ type: string; status: string; fileUrl: string }>;
  backgroundCheck: { status: string } | null;
  facialVerification: { passed: boolean; similarityScore: number } | null;
}

export const DriverActivationPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [selectedDriver, setSelectedDriver] = useState<DriverPendingReview | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('pending_review');

  const { data: drivers, isLoading } = useQuery({
    queryKey: ['drivers-pending', filterStatus],
    queryFn: () =>
      api.get<DriverPendingReview[]>(`/admin/drivers/pending?status=${filterStatus}`).then((r) => r.data),
    refetchInterval: 30_000, // Refresh every 30s
  });

  const activateMutation = useMutation({
    mutationFn: (driverId: string) => api.post(`/admin/drivers/${driverId}/activate`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['drivers-pending'] });
      setSelectedDriver(null);
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ driverId, reason }: { driverId: string; reason: string }) =>
      api.post(`/admin/drivers/${driverId}/reject`, { reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['drivers-pending'] });
      setSelectedDriver(null);
    },
  });

  const getStatusBadge = (status: string) => {
    const styles = {
      pending_review: 'bg-yellow-100 text-yellow-800',
      approved: 'bg-green-100 text-green-800',
      rejected: 'bg-red-100 text-red-800',
      incomplete: 'bg-gray-100 text-gray-800',
    };
    return (
      <span className={`px-2 py-1 rounded-full text-xs font-medium ${styles[status] ?? 'bg-gray-100 text-gray-800'}`}>
        {status.replace('_', ' ').toUpperCase()}
      </span>
    );
  };

  return (
    <div className="h-full flex">
      {/* Left: Driver List */}
      <div className="w-96 border-r bg-white flex flex-col">
        <div className="p-4 border-b">
          <h2 className="text-lg font-semibold text-gray-900">Driver Activation</h2>
          <div className="mt-2">
            <select
              className="w-full border rounded-lg px-3 py-2 text-sm"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="pending_review">Pending Review</option>
              <option value="incomplete">Incomplete</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            {drivers?.length ?? 0} drivers
          </p>
        </div>

        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="p-4 text-center text-gray-500">Loading...</div>
          ) : (
            drivers?.map((driver) => (
              <button
                key={driver.id}
                onClick={() => setSelectedDriver(driver)}
                className={`w-full text-left p-4 border-b hover:bg-gray-50 transition-colors ${
                  selectedDriver?.id === driver.id ? 'bg-blue-50 border-l-4 border-l-blue-500' : ''
                }`}
              >
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-medium text-gray-900">
                      {driver.user.firstName} {driver.user.lastName}
                    </p>
                    <p className="text-sm text-gray-500">{driver.user.email}</p>
                    <p className="text-xs text-gray-400 mt-1">
                      {driver.onboardingCountry} · Stage: {driver.currentStage.replace('_', ' ')}
                    </p>
                  </div>
                  {getStatusBadge(driver.validationStatus)}
                </div>
                <p className="text-xs text-gray-400 mt-2">
                  {new Date(driver.submittedAt).toLocaleDateString()}
                </p>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right: Driver Detail */}
      <div className="flex-1 overflow-y-auto p-6">
        {!selectedDriver ? (
          <div className="h-full flex items-center justify-center text-gray-400">
            <div className="text-center">
              <Eye className="w-16 h-16 mx-auto mb-4 opacity-30" />
              <p>Select a driver to review</p>
            </div>
          </div>
        ) : (
          <div className="max-w-3xl">
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 className="text-xl font-bold text-gray-900">
                  {selectedDriver.user.firstName} {selectedDriver.user.lastName}
                </h3>
                <p className="text-gray-500">{selectedDriver.user.email} · {selectedDriver.user.phone}</p>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    const reason = prompt('Rejection reason:');
                    if (reason) rejectMutation.mutate({ driverId: selectedDriver.id, reason });
                  }}
                  disabled={rejectMutation.isPending}
                  className="flex items-center gap-2 px-4 py-2 bg-red-50 text-red-700 rounded-lg hover:bg-red-100 border border-red-200 font-medium disabled:opacity-50"
                >
                  <XCircle className="w-4 h-4" />
                  Reject
                </button>
                <button
                  onClick={() => activateMutation.mutate(selectedDriver.id)}
                  disabled={activateMutation.isPending}
                  className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 font-medium disabled:opacity-50"
                >
                  <CheckCircle className="w-4 h-4" />
                  {activateMutation.isPending ? 'Activating...' : 'Activate Driver'}
                </button>
              </div>
            </div>

            {/* Verification Checks */}
            <div className="grid grid-cols-2 gap-4 mb-6">
              <VerificationCard
                title="Facial Recognition"
                status={selectedDriver.facialVerification?.passed ? 'pass' : 'fail'}
                detail={
                  selectedDriver.facialVerification
                    ? `Similarity: ${(selectedDriver.facialVerification.similarityScore * 100).toFixed(1)}%`
                    : 'Not completed'
                }
              />
              <VerificationCard
                title="Background Check"
                status={
                  selectedDriver.backgroundCheck?.status === 'clear'
                    ? 'pass'
                    : selectedDriver.backgroundCheck?.status === 'pending'
                    ? 'pending'
                    : 'fail'
                }
                detail={selectedDriver.backgroundCheck?.status ?? 'Not started'}
              />
            </div>

            {/* Documents */}
            <div className="bg-white rounded-xl border p-5 mb-6">
              <h4 className="font-semibold text-gray-900 mb-4">Documents</h4>
              <div className="space-y-3">
                {selectedDriver.documents.map((doc) => (
                  <div key={doc.type} className="flex justify-between items-center p-3 bg-gray-50 rounded-lg">
                    <div>
                      <p className="font-medium capitalize">{doc.type.replace('_', ' ')}</p>
                      {getStatusBadge(doc.status)}
                    </div>
                    <a
                      href={doc.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline text-sm"
                    >
                      View Document
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const VerificationCard: React.FC<{
  title: string;
  status: 'pass' | 'fail' | 'pending';
  detail: string;
}> = ({ title, status, detail }) => {
  const icons = {
    pass: <CheckCircle className="w-6 h-6 text-green-500" />,
    fail: <XCircle className="w-6 h-6 text-red-500" />,
    pending: <Clock className="w-6 h-6 text-yellow-500" />,
  };

  const borders = {
    pass: 'border-green-200 bg-green-50',
    fail: 'border-red-200 bg-red-50',
    pending: 'border-yellow-200 bg-yellow-50',
  };

  return (
    <div className={`border rounded-xl p-4 ${borders[status]}`}>
      <div className="flex items-center gap-3 mb-1">
        {icons[status]}
        <h5 className="font-medium text-gray-900">{title}</h5>
      </div>
      <p className="text-sm text-gray-600 ml-9">{detail}</p>
    </div>
  );
};
